'use client';

import type { Box } from '@books/page-curl/frame';
import type { VerticalDrag } from '@books/page-curl/react';
import { onZoom, zoomed } from '@books/page-curl/zoom';
import { EditBar, useLatestText } from '@books/editor';
import { Button, buttonVariants, ChevronLeftIcon } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { BookInfo } from '../../../../components/BookInfo';
import { LanguageSwitcher } from '../../../../components/LanguageSwitcher';
import { useLocaleSwitch } from '../../../../i18n/LocaleProvider';
import { ownerLocale } from '../../../../i18n/routing';
import { boxOf } from '../../../../opening/face';
import { PHONE, REDUCE, ScreenFade, useMedia, WIDE } from '../../../../opening/Opening';
import { pageOf, registerScreen } from '../../../../opening/position-memory';
import { BookTitles } from './BookTitles';
import { BookViewer } from './BookViewer';
import { Face } from './Face';
import { pendingTurn } from './pending-turn';
import { PhoneBook } from './PhoneBook';
import type { ScreenBook } from './screen-books';
import type { Side } from './switch';
import { SwitchController, type Switching } from './switch-controller';
import { useCubePress, useSwitchKeysAndWheel } from './switch-input';
import { useCube } from './use-cube';
import { usePreparedFaces } from './use-prepared-faces';

/** How long after a landing the viewer gets its Book: with another press by then, the cube turns on with no viewer built between, ms. */
const NO_PRESS_MS = 100;
/** How long the cube's face stays under the viewer that takes over from it, ms. */
const LANDING_MS = 150;

/**
 * The Book screen: top bar, Title rows, the Book, and the Book dots; in a small window the Title rows are for screen readers
 * only and the dots stand beside ‹ n / m › (globals.css, #437). A Switch (dots, ↑/↓, a vertical drag or wheel) moves to
 * another Book in place, like a cube turning on a spring, and replaces the URL, so Back still returns to the home screen.
 *
 * A phone has a screen of its own (PhoneBook.tsx), except in Edit mode.
 *
 * `edit`: the edit Book screen, inside an `<Editor>`: the top bar is the edit bar (with the Owner's `email` and
 * `signOut`), the printed Title, Translated title and description are edited in place in the Site language, and every
 * link stays in Edit mode.
 */
export function BookScreen(props: ComponentProps<typeof FullBookScreen>) {
  const phone = useMedia(PHONE);
  if (phone && !props.edit) return <PhoneBook book={props.books[props.start]!} />;
  return <FullBookScreen {...props} />;
}

/**
 * A Switch, step by step: the controller (switch-controller.ts) decides, `sync` shows what it says.
 * 1. `switching`: the cube stands in for the viewer and turns (use-cube.ts); `index` is already the new Book.
 * 2. It has settled: the viewer gets the Book (`shown`) and loads it, still under the cube.
 * 3. `onReady`: the viewer shows, the cube's face lies under it a moment longer (`landing`).
 */
function FullBookScreen({
  books,
  start,
  edit,
}: {
  books: ScreenBook[];
  start: number;
  edit?: { email: string; signOut: () => Promise<void> };
}) {
  const locale = useLocale();
  const { routeLocale } = useLocaleSwitch();
  const reduce = useMedia(REDUCE);
  const spread = useMedia(WIDE);
  const [ctl] = useState(() => new SwitchController({ count: books.length, start }));
  const [pending] = useState(pendingTurn);
  /** The Book the screen is on (Title rows, dots, URL). */
  const [index, setIndex] = useState(start);
  /** The Book in the viewer: it changes only once the cube has settled, so the rest of a Book loads after it. */
  const [shown, setShown] = useState(start);
  const [switching, setSwitching] = useState<Switching | null>(null);
  /** The Switch the viewer has just taken over: its face stays under the canvas till that has been on the screen. */
  const [landing, setLanding] = useState<Switching | null>(null);
  /** The Book of the URL and title, and the Book in the viewer, as last written. */
  const written = useRef({ index: start, shown: start });
  /** The viewer has its Book's Pages in: a Switch back to that Book has nothing to wait for. */
  const viewerReady = useRef(false);
  /** Gives the viewer its Book, NO_PRESS_MS after the landing. */
  const viewerTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** A finger moved the cube last: the viewer gets its Book at once, as a drag that starts before it is ready is skipped. */
  const dragged = useRef(false);
  const screen = useRef<HTMLElement>(null);
  const main = useRef<HTMLDivElement>(null);

  // back on the Book of its URL whenever the Shelf shows (showShelf); in render, as a hidden Screen has no effects
  const [reset] = useState(() => () => {
    ctl.reset();
    written.current = { index: start, shown: start };
    viewerReady.current = false;
    clearTimeout(viewerTimer.current);
    pending.cancel();
    setIndex(start);
    setShown(start);
    setSwitching(null);
    setLanding(null);
  });
  registerScreen(reset);
  useEffect(() => ctl.setReduce(reduce), [ctl, reduce]);

  // the Book's still image lies in its box from the viewer's first render on, before there is a canvas (#291)
  const bookElement = () => main.current?.querySelector('.book-still, .book-closed');
  const bookBox = (): Box => {
    const el = bookElement();
    return el ? boxOf(el) : { w: 0, h: 0 };
  };
  /** The Pages Book `i` shows: as its reader left it. A Switch never opens or closes a Book (#426). */
  const shows = (i: number) => pageOf(books[i]!.slug);
  const closed = (i: number) => shows(i) === 0 || shows(i) > books[i]!.pages.length;
  /** The cube's side with Book `i` on it: a closed Book's fills the screen, as the Book does, an open one's the box. */
  const sideOf = (i: number, { box: { w, h, room } }: Switching): Side =>
    closed(i) && room ? { x: room.x + room.w / 2, y: room.y + room.h / 2, h: room.h } : { x: w / 2, y: h / 2, h };

  const cube = useCube(ctl, switching, sideOf);
  const faceOnScreen = useRef(false);
  const { prepared, prepareSoon, loadNow } = usePreparedFaces({
    ...{ books, shows, spread, main, bookBox, ctl, faceOnScreen },
    faces: cube.faces,
  });

  // The controls the large closed Book covered as the Switch began (`data-large`) stay faded while the cube turns to
  // another closed one. The viewer marks them, and takes its mark away for a Switch
  const stage = () => main.current?.querySelector<HTMLElement>('.book-stage');
  const [covered, setCovered] = useState<string>();
  const coveredControls = switching && closed(switching.from) && closed(switching.to) ? covered : undefined;
  useLayoutEffect(() => {
    if (coveredControls !== undefined) stage()?.setAttribute('data-large', coveredControls);
  }, [switching, coveredControls]);

  /** Shows what the controller says: the URL and title, the Books, the cube; Next.js keeps its router in step. */
  const sync = () => {
    if (ctl.switching?.settled && ctl.shown === written.current.shown && viewerReady.current) {
      // round to the Book the viewer never left: it takes over at once
      setLanding(ctl.switching);
      ctl.ready();
      prepareSoon();
    }
    if (ctl.index !== written.current.index) {
      written.current.index = ctl.index;
      const book = books[ctl.index]!;
      history.replaceState(null, '', `/${locale}${edit ? '/edit' : ''}/books/${book.slug}`);
      document.title = book.title;
    }
    if (ctl.switching && !switching) setCovered(stage()?.dataset.large);
    setIndex(ctl.index);
    setSwitching(ctl.switching);
    if (ctl.switching) setLanding(null);
    clearTimeout(viewerTimer.current);
    if (ctl.shown === written.current.shown) return;
    const showInViewer = () => {
      written.current.shown = ctl.shown;
      viewerReady.current = false;
      setShown(ctl.shown);
    };
    if (!ctl.switching || dragged.current || pending.waits()) showInViewer();
    else if (!ctl.moving) viewerTimer.current = setTimeout(showInViewer, NO_PRESS_MS);
  };

  /**
   * Switch to Book `to`, or one Book down (`{ step: 1 }`) or up (-1) from the controller's own Book, which React's
   * `index` may lag (#351), round from the last to the first (switch-controller.ts).
   */
  const switchTo = (to: number | { step: 1 | -1 }) => {
    dragged.current = false;
    pending.cancel(); // it was for the Book the screen now leaves
    if (typeof to === 'number') ctl.request(to, bookBox());
    else ctl.step(to.step, bookBox());
    cube.redirect();
    sync();
    cube.run(sync);
  };
  const onVerticalDrag = (drag: VerticalDrag) => {
    dragged.current = true;
    pending.cancel();
    ctl.drag(drag, bookBox());
    sync();
    if (drag.phase === 'move') cube.follow();
    cube.run(sync);
  };
  const input = {
    onCube: () => !!(ctl.switching ?? switching),
    step: (step: 1 | -1) => switchTo({ step }),
    pending,
  };
  useSwitchKeysAndWheel({ ...input, main });
  const cubePress = useCubePress({
    ...input,
    clickTurns(x) {
      if (closed(ctl.index)) return shows(ctl.index) === 0 ? 1 : -1;
      const book = bookElement()?.getBoundingClientRect();
      if (!book || x <= book.left || x >= book.right) return 0;
      return x > book.left + book.width / 2 ? 1 : -1;
    },
  });

  // zoomed in, one finger or a wheel moves the view (globals.css `[data-zoomed]`, #440)
  useEffect(() => {
    const mark = () => void screen.current?.toggleAttribute('data-zoomed', zoomed());
    mark();
    return onZoom(mark);
  }, []);

  // a Turn right after a landing: the cube's face would show through it
  const onTurn = useCallback(() => {
    setLanding(null);
    prepareSoon(); // the Book's face shows another Page now: drawn once it lies still, not as the cube turns
  }, [prepareSoon]);
  useEffect(() => {
    if (!landing) return;
    const timer = setTimeout(() => setLanding(null), LANDING_MS);
    return () => clearTimeout(timer);
  }, [landing]);
  const { faces } = cube;
  useLayoutEffect(() => {
    faceOnScreen.current = !!(switching || landing);
    if (faceOnScreen.current) return;
    for (const el of faces.current.values()) el.style.opacity = '0';
  }, [switching, landing, faces]);

  // the viewer has the incoming Book's pages in: the curl takes over from the cube's static face
  const onReady = useCallback(() => {
    viewerReady.current = true;
    // one still up while the next Book waits for it (NO_PRESS_MS): not this Book's
    if (written.current.shown !== ctl.shown) return;
    const was = ctl.switching;
    ctl.ready();
    if (was && !ctl.switching) setLanding(was);
    setSwitching(ctl.switching);
    loadNow(); // a Switch may come before the Book has lain still
    prepareSoon();
  }, [ctl, prepareSoon, loadNow]);

  const book = books[index]!;
  const face = (i: number, box: Box) => <Face book={books[i]!} shown={shows(i)} spread={spread} box={box} />;
  const onCube = switching ?? landing;
  const cubeBox = onCube?.box ?? prepared?.box;
  /** The Books on the cube: the two that turn, and those that wait, as they would come from the Book the screen is on. */
  const booksOnCube = cubeBox
    ? [...books.keys()].filter((i) => i === onCube?.from || i === onCube?.to || (prepared && i < prepared.faces))
    : [];
  return (
    <ScreenFade>
      <main ref={screen} className="book-screen" data-edit={edit ? '' : undefined}>
        {/* the route's Site language: a link to the other one would rebuild every Screen (LocaleProvider) */}
        <TopBar book={book} home={`/${routeLocale}${edit ? '/edit' : ''}`} edit={edit} />
        <BookTitles book={book} edit={!!edit} />
        <div ref={main} className="book-main" data-switching={switching ? '' : undefined} {...cubePress}>
          {cubeBox && (
            <CubeStage at={bookElement} box={cubeBox} standsIn={!!onCube}>
              {booksOnCube.map((i) => (
                <div
                  key={books[i]!.slug}
                  ref={(el) => {
                    if (!el) return;
                    faces.current.set(i, el);
                    return () => void faces.current.delete(i);
                  }}
                  className="cube-face"
                  data-face={i === onCube?.to ? 'to' : i === onCube?.from ? 'from' : undefined}
                >
                  {face(i, cubeBox)}
                </div>
              ))}
            </CubeStage>
          )}
          <BookViewer
            key={books[shown]!.slug}
            book={books[shown]!}
            switching={!!switching}
            coveredControls={coveredControls}
            counterBook={
              switching ? { shown: shows(index), pages: book.pages.length, hasBack: !!book.back } : undefined
            }
            onReady={onReady}
            onVerticalDrag={onVerticalDrag}
            pending={pending}
            onTurn={onTurn}
            face={(box) => face(shown, box)}
          />
          <BookDots books={books} index={index} onPick={switchTo} />
        </div>
      </main>
    </ScreenFade>
  );
}

/** Back to the Shelf (`home`), ⓘ and the language switcher; the edit bar in Edit mode. */
function TopBar({
  book,
  home,
  edit,
}: { book: ScreenBook; home: string } & Pick<ComponentProps<typeof FullBookScreen>, 'edit'>) {
  const t = useTranslations('Book');
  const back = (
    <Link
      href={home}
      className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'no-underline' })}
      aria-label={t('back')}
    >
      <ChevronLeftIcon aria-hidden className="size-6" />
    </Link>
  );
  const end = (
    <>
      <BookInfo book={{ ...book, ...book.texts }} edit={!!edit} />
      <LanguageSwitcher />
    </>
  );
  if (edit)
    return (
      <EditBar email={edit.email} signOut={edit.signOut} back={back}>
        {end}
      </EditBar>
    );
  return (
    <header className="book-bar">
      {back}
      <div>{end}</div>
    </header>
  );
}

function BookDots({ books, index, onPick }: { books: ScreenBook[]; index: number; onPick: (i: number) => void }) {
  const t = useTranslations('Book');
  const content = ownerLocale(useLocale());
  // in Edit mode the dots speak each printed Title as the Owner last left it
  const latest = useLatestText();
  return (
    <nav className="book-dots" aria-label={t('books')}>
      {books.map((b, i) => (
        <Button
          key={b.slug}
          variant="ghost"
          size="icon"
          aria-label={latest({ slug: b.slug, field: 'title', locale: content }, b.title)}
          lang={b.language}
          aria-current={i === index}
          onClick={() => onPick(i)}
        >
          <span aria-hidden className="dot" />
        </Button>
      ))}
    </nav>
  );
}

/** The cube's place: over the Book's box, whose element `at` finds. `.cube` only while it `standsIn` for the viewer. */
function CubeStage({
  at,
  box,
  standsIn,
  children,
}: {
  at: () => Element | null | undefined;
  box: Box;
  standsIn: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const place = useEffectEvent(() => {
    const [el, book] = [ref.current, at()];
    if (!el || !book) return;
    const [r, main] = [book.getBoundingClientRect(), el.parentElement!.getBoundingClientRect()];
    Object.assign(el.style, { left: `${r.left - main.left}px`, top: `${r.top - main.top}px` });
  });
  useLayoutEffect(() => place(), [box]);
  return (
    <div
      ref={ref}
      className={standsIn ? 'cube-stage cube' : 'cube-stage'}
      style={{ width: box.w, height: box.h }}
      aria-hidden
      inert
    >
      {children}
    </div>
  );
}
