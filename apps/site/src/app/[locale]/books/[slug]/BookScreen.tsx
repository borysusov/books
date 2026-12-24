'use client';

import { DEFAULTS } from '@books/page-curl/config';
import { bookPlaces, fillsPage, openAt, zoomTo, type Box, type ClosedPlace } from '@books/page-curl/frame';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import type { VerticalDrag } from '@books/page-curl/react';
import type { Book, PageImage } from '@books/books';
import { EditableText, EditBar, useLatestText } from '@books/editor';
import { Button, buttonVariants, ChevronLeftIcon } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { BookInfo } from '../../../../components/BookInfo';
import { LanguageSwitcher } from '../../../../components/LanguageSwitcher';
import Link from 'next/link';
import { useLocaleSwitch } from '../../../../i18n/LocaleProvider';
import { ownerLocale } from '../../../../i18n/routing';
import { BookViewer, EndCard, forBook, type End } from './BookViewer';
import { boxOf, copyUrl } from '../../../../opening/face';
import { Linen, REDUCE, ScreenFade, useMedia, WIDE } from '../../../../opening/Opening';
import { pageOf, registerScreen, rememberPage } from '../../../../opening/position-memory';
import { endCardColours } from './tone';
import { neighbour, wheelSwitch } from './switch';
import { SwitchController, type Switching } from './switch-controller';
import { frameLoop } from './frame-loop';
import { scrollsText, wheelGesture } from '@books/page-curl/wheel';
import { onZoom, zoomed } from '@books/page-curl/zoom';

/** What the Book screen needs of a Book; the server sends every Book on the Shelf, in Shelf order. */
export type ScreenBook = {
  slug: string;
  /** The printed Title, in the Book language (ADR-0005). */
  title: string;
  language: 'be' | 'ru';
  /** The Owner text in every Site language: the screen shows the Site language's, and switches it in place (#188). */
  texts: Pick<Book, 'titleTranslation' | 'description'>;
  /** The Cover as the Shelf shows it: the closed Book (#11). */
  cover: PageImage;
  /** Page images, Cover first, each as its web copies (smallest first), and the blur placeholder of each. */
  pages: ImageVariant[][];
  blurs: string[];
  /** The Back cover, which the Book closes on after the End card (#425): its web copies, blur placeholder and shape; none in a store seeded before it. */
  back?: { copies: ImageVariant[]; blur: string; aspect: number };
  /** A Page's width / height (the Cover may differ a little, and is fitted inside). */
  aspect: number;
  end: End;
};

/**
 * The Book screen: top bar, Title rows, the Book, and the Book dots; on a phone the Title rows are for screen readers
 * only and the dots stand beside ‹ n / m › (globals.css, #437). A Switch (dots, ↑/↓, a vertical drag or wheel) moves to another Book in place, like a cube
 * turning on a spring, and replaces the URL, so Back still returns to the home screen.
 *
 * `edit`: the edit Book screen, inside an `<Editor>`: the top bar is the edit bar (with the Owner's `email` and
 * `signOut`), the printed Title, Translated title and description are edited in place in the Site language, and every
 * link stays in Edit mode.
 */
export function BookScreen({
  books,
  start,
  edit,
}: {
  books: ScreenBook[];
  start: number;
  edit?: { email: string; signOut: () => Promise<void> };
}) {
  const t = useTranslations('Book');
  const locale = useLocale();
  const content = ownerLocale(locale);
  const { routeLocale } = useLocaleSwitch();
  const reduce = useMedia(REDUCE);
  // in Edit mode the Book dots speak each printed Title as the Owner last left it
  const latest = useLatestText();
  const wide = useMedia(WIDE);
  /** The Switch's rules (switch-controller.ts); the screen keeps the frames, the cube's styles, the URL and title. */
  const [ctl] = useState(() => new SwitchController({ count: books.length, start }));
  /** The Book the screen is on (Title rows, dots, URL). */
  const [index, setIndex] = useState(start);
  /** The Book in the viewer: it changes only once the cube has settled, so the rest of a Book loads after it. */
  const [shown, setShown] = useState(start);
  const [switching, setSwitching] = useState<Switching | null>(null);
  /** The Book of the URL and title, and the Book in the viewer, as last written. */
  const at = useRef({ index: start, shown: start });
  // back on the Book of its URL whenever the Shelf shows (showShelf); in render, as a hidden Screen has no effects
  const [reset] = useState(() => () => {
    ctl.reset();
    at.current = { index: start, shown: start };
    setIndex(start);
    setShown(start);
    setSwitching(null);
  });
  registerScreen(reset);
  useEffect(() => ctl.setReduce(reduce), [ctl, reduce]);
  const cube = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  // the canvas, else the cube in its place: the frame a Switch settles the viewer of its Book has no canvas yet, and a
  // Switch queued behind it starts then (#291)
  const viewBox = (): Box => {
    const el = main.current?.querySelector('.book-view, .cube');
    return el ? boxOf(el) : { w: 0, h: 0 };
  };
  /** The cube's frames; a Book screen hidden mid-Switch stops them, and the next Switch there runs them again. */
  const [frames] = useState(frameLoop);
  useEffect(() => () => frames.stop(), [frames]);

  /** The Switch the cube shows (its faces), as React last committed it. */
  const drawn = useRef<Switching | null>(null);
  // a new cube (other faces): its turn once React has drawn it, never on the faces of the one before
  useLayoutEffect(() => {
    drawn.current = switching;
    if (switching && !switching.settled) cube.current?.style.setProperty('--turn', String(ctl.turn));
  }, [ctl, switching]);

  /** Book `i` lies open: not closed on its Cover, nor on its Back cover. */
  const open = (i: number) => {
    const shown = pageOf(books[i]!.slug);
    return shown > 0 && shown <= books[i]!.pages.length;
  };
  /** The Pages Book `i` shows: its remembered ones; brought by a Switch from an open Book, never its Cover (#390). */
  const shows = (i: number, sw: Switching | null) =>
    pageOf(books[i]!.slug) || (sw && i === sw.to && open(sw.from) ? 1 : 0);

  /** Show what the controller says: the URL and title, the Books, the cube; Next.js keeps its router in step. */
  const sync = () => {
    const sw = ctl.switching;
    if (ctl.index !== at.current.index) {
      at.current.index = ctl.index;
      history.replaceState(null, '', `/${locale}${edit ? '/edit' : ''}/books/${books[ctl.index]!.slug}`);
      document.title = books[ctl.index]!.title;
    }
    if (ctl.shown !== at.current.shown) {
      at.current.shown = ctl.shown;
      // the Switch is done: only now does the Book it brought stay open, not when it springs back (#390)
      const n = shows(ctl.shown, sw);
      if (n) rememberPage(books[ctl.shown]!.slug, n);
    }
    setIndex(ctl.index);
    setShown(ctl.shown);
    setSwitching(sw);
  };

  /** The cube's frames, while its spring runs or a queued Switch waits. */
  const run = () => {
    if (!ctl.moving) return;
    frames.start((dt) => {
      ctl.tick(dt);
      const was = drawn.current;
      const sw = ctl.switching;
      const el = cube.current;
      // the cube React shows, still the same faces: its turn now
      if (el && was && (!sw || (sw.from === was.from && sw.to === was.to && sw.dir === was.dir))) {
        el.style.setProperty('--turn', String(ctl.turn));
        // flat in this very frame: a 3D layer at rest is still resampled, a px off and soft, so the change to the
        // flat Book would show a frame after the motion ends (#187)
        if (!sw || sw.settled) el.dataset.rest = sw ? 'to' : 'from';
      }
      sync();
      return ctl.moving;
    });
  };

  /**
   * Switch to Book `to`, or one Book down (`{ step: 1 }`) or up (-1) from the controller's own Book, which React's
   * `index` may lag (#351), round from the last to the first (switch-controller.ts).
   */
  const switchTo = (to: number | { step: 1 | -1 }) => {
    if (typeof to === 'number') ctl.request(to, viewBox());
    else ctl.step(to.step, viewBox());
    sync();
    run();
  };

  const onVerticalDrag = (d: VerticalDrag) => {
    ctl.drag(d, viewBox());
    sync();
    // following the finger: the cube React shows takes the turn now
    if (d.phase === 'move' && ctl.switching === drawn.current) {
      cube.current?.style.setProperty('--turn', String(ctl.turn));
    }
    run();
  };

  // zoomed in, one finger or a wheel moves the view (globals.css `[data-zoomed]`, #440)
  const screen = useRef<HTMLElement>(null);
  useEffect(() => {
    const mark = () => void screen.current?.toggleAttribute('data-zoomed', zoomed());
    mark();
    return onZoom(mark);
  }, []);

  // one wheel / trackpad gesture Switches one Book (docs/plan.md "Switch input")
  const wheel = useRef(wheelGesture());
  const onWheel = useEffectEvent((e: WheelEvent) => {
    if (!forBook(e) || zoomed()) return;
    if (Math.abs(e.deltaY) >= Math.abs(e.deltaX) && scrollsText(e.target)) return; // the End card's text scrolls (#439)
    // the browser must not pull the page (#391); a horizontal one off the Book stays its own (back and forward)
    if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : 1; // lines → px
    const step = wheelSwitch(wheel.current, e.deltaX * k, e.deltaY * k, e.timeStamp);
    if (step) switchTo({ step });
  });
  useEffect(() => {
    const listener = (e: WheelEvent) => onWheel(e);
    // not passive, which browsers make a wheel listener on `window` by default: it cancels
    window.addEventListener('wheel', listener, { passive: false });
    return () => window.removeEventListener('wheel', listener);
  }, []);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!forBook(e) || scrollsText(e.target)) return;
    if (e.key === 'ArrowDown') switchTo({ step: 1 });
    else if (e.key === 'ArrowUp') switchTo({ step: -1 });
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // the neighbours' Cover and first Page or Spread, so their face is ready when a Switch starts, closed or open (#390);
  // the Shelf goes round (#406), so with two Books both neighbours are one, and with one it is the Book itself
  useEffect(() => {
    const box = viewBox();
    const near = new Set(([1, -1] as const).map((dir) => neighbour(index, dir, books.length)));
    near.delete(index);
    for (const n of near) {
      const b = books[n]!;
      for (const i of b.pages.slice(0, wide ? 3 : 2).keys()) new Image().src = copyUrl(b, i, wide, box);
    }
  }, [books, index, wide]);

  // the viewer has the incoming Book's pages in: the curl takes over from the cube's static face
  const onReady = useCallback(() => {
    ctl.ready();
    setSwitching(ctl.switching);
  }, [ctl]);

  const book = books[index]!;
  const translated = book.texts.titleTranslation[content];
  const viewing = books[shown]!;
  const face = (i: number, box: Box, still?: boolean) => (
    <Face book={books[i]!} shown={shows(i, switching)} spread={wide} box={box} still={still} />
  );
  // the route's Site language: a link to the other one would rebuild every Screen (LocaleProvider)
  const back = (
    <Link
      href={`/${routeLocale}${edit ? '/edit' : ''}`}
      className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'no-underline' })}
      aria-label={t('back')}
    >
      <ChevronLeftIcon aria-hidden className="size-6" />
    </Link>
  );
  // ⓘ and the language switcher, on the right
  const end = (
    <>
      <BookInfo book={{ ...book, ...book.texts }} edit={!!edit} />
      <LanguageSwitcher />
    </>
  );
  return (
    <ScreenFade>
      <main ref={screen} className="book-screen" data-edit={edit ? '' : undefined}>
        {edit ? (
          <EditBar email={edit.email} signOut={edit.signOut} back={back}>
            {end}
          </EditBar>
        ) : (
          <header className="book-bar">
            {back}
            <div>{end}</div>
          </header>
        )}
        {/* live: a Switch announces the new Title */}
        <div className="book-titles" aria-live="polite">
          {/* the printed Title stays in the Book language (ADR-0005) */}
          {edit ? (
            <>
              {/* the printed Title is one for every Site language: nothing is missing, nothing falls back */}
              <EditableText
                key={`${book.slug}/title`}
                as="h1"
                lang={book.language}
                slug={book.slug}
                field="title"
                locale={content}
                texts={{ [content]: book.title }}
                marker="none"
              />
              {/* only this Site language's: the public screen shows no other language's translation */}
              <EditableText
                key={`${book.slug}/translated`}
                as="p"
                slug={book.slug}
                field="titleTranslation"
                locale={content}
                texts={{ [content]: translated }}
                marker="translation"
              />
            </>
          ) : (
            <>
              <h1 lang={book.language}>{book.title}</h1>
              {translated && <p>{translated}</p>}
            </>
          )}
          <p className="secondary">{t('language', { language: book.language })}</p>
          {/* the Translated title's row, empty, under the others: the Book's box must not change with the Book a Switch
              goes to, or the Book jumps once the cube, fitted in the box from before the Switch, is gone (#253) */}
          {!edit && !translated && <p aria-hidden>{'\u00a0'}</p>}
        </div>
        <div ref={main} className="book-main">
          <BookViewer
            key={viewing.slug}
            slug={viewing.slug}
            cover={viewing.cover}
            aspect={viewing.aspect}
            pages={viewing.pages}
            back={viewing.back}
            end={viewing.end}
            switching={!!switching}
            counterBook={
              switching ? { shown: shows(index, switching), pages: book.pages.length, hasBack: !!book.back } : undefined
            }
            onReady={onReady}
            onVerticalDrag={onVerticalDrag}
            face={(box) => face(shown, box, true)}
          >
            {switching && (
              <div
                ref={cube}
                className="cube"
                aria-hidden
                inert
                data-rest={switching.settled ? 'to' : undefined}
                style={
                  { '--dir': switching.dir, '--turn': switching.settled ? switching.dir : undefined } as CSSProperties
                }
              >
                <div className="cube-body">
                  <div className="cube-face" data-face="from">
                    <Shrinking
                      book={books[switching.from]!}
                      shown={shows(switching.from, switching)}
                      spread={wide}
                      box={switching.box}
                    >
                      {face(switching.from, switching.box)}
                    </Shrinking>
                  </div>
                  {switching.to !== switching.from && (
                    <div className="cube-face" data-face="to">
                      {face(switching.to, switching.box)}
                    </div>
                  )}
                </div>
              </div>
            )}
          </BookViewer>
          <nav className="book-dots" aria-label={t('books')}>
            {books.map((b, i) => (
              <Button
                key={b.slug}
                variant="ghost"
                size="icon"
                aria-label={latest({ slug: b.slug, field: 'title', locale: content }, b.title)}
                lang={b.language}
                aria-current={i === index}
                onClick={() => switchTo(i)}
              >
                <span aria-hidden className="dot" />
              </Button>
            ))}
          </nav>
        </div>
      </main>
    </ScreenFade>
  );
}

/** A linear-light value (0–1) as an sRGB channel (0–255). */
const srgb = (v: number) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));

/**
 * A Page seen through its Sheet, mirrored, as the curl's shader draws it: `mix(page, white, backWhite) × (1 − backShade)`
 * in linear light, here by an SVG filter, which computes in linear light too (an sRGB opacity did not match, #188).
 * Round a Page that does not fill its half, the shader's white through the same mix: `1 − backShade`. The filter's id
 * is its own: Next keeps other Screens mounted, hidden, with their own faces.
 */
function SeeThrough({ children }: { children: ReactNode }) {
  const id = useId();
  const { backWhite: white, backShade: shade } = DEFAULTS;
  const fn = { type: 'linear', slope: (1 - white) * (1 - shade), intercept: white * (1 - shade) } as const;
  const paper = srgb(1 - shade);
  return (
    <div
      className="see-through"
      style={{ background: `rgb(${paper} ${paper} ${paper})`, '--see-through': `url(#${id})` } as CSSProperties}
    >
      <svg aria-hidden width="0" height="0" className="absolute">
        <filter id={id} colorInterpolationFilters="linearRGB">
          <feComponentTransfer>
            <feFuncR {...fn} />
            <feFuncG {...fn} />
            <feFuncB {...fn} />
          </feComponentTransfer>
        </filter>
      </svg>
      {children}
    </div>
  );
}

/** The linen on the Board's band, `width` px either side of the spine: its tile starts at the spine, as the curl's (#423). */
function BoardLinen({ spine, width }: { spine: number; width: number }) {
  const left = Math.max(0, spine - width);
  return <span className="linen" style={{ left, width: spine + width - left, backgroundPositionX: spine - left }} />;
}

/**
 * Round the face of the Book a Switch leaves: closed, it is large, and comes to the cube's size as the cube starts to
 * turn, or back with it (globals.css `.cube-large`, #426).
 */
function Shrinking({
  book,
  shown,
  spread,
  box,
  children,
}: {
  book: ScreenBook;
  shown: number;
  spread: boolean;
  box: Box;
  children: ReactNode;
}) {
  const { right, back } = openAt(shown, book.pages.length, spread, !!book.back);
  const shapes = { aspect: book.aspect, coverAspect: book.cover.w / book.cover.h, backAspect: book.back?.aspect };
  const places = bookPlaces(shapes, box, spread);
  const closed = back ? places.back : right === 0 ? places.front : null;
  if (!closed || !box.room) return children;
  const { sx, sy, x, y } = zoomTo(closed.small, closed.large);
  return (
    <div className="cube-large" style={{ '--sx': sx, '--sy': sy, '--x': `${x}px`, '--y': `${y}px` } as CSSProperties}>
      {children}
    </div>
  );
}

/**
 * A static image of what the viewer shows of a Book with `shown` Pages shown (0: the Cover, one past the End card: the Back cover), placed in `box` as the
 * curl places it: its root is the Board's outline. A cube face, or (`still`) the Book's still image under the curl.
 */
function Face({
  book,
  shown,
  spread,
  box,
  still,
}: {
  book: ScreenBook;
  shown: number;
  spread: boolean;
  box: Box;
  still?: boolean;
}) {
  const { left, right, seeThrough, back } = openAt(shown, book.pages.length, spread, !!book.back);
  const shapes = { aspect: book.aspect, coverAspect: book.cover.w / book.cover.h, backAspect: book.back?.aspect };
  const places = bookPlaces(shapes, box, spread);
  const { w, h, x, y, board, pageW } = places.fit;
  // the Cover: as tall as the Board's outline, the whole image across from the spine (#198), never short of the Board (#295)
  const coverW = places.front.small.w;
  // a closed Book is large in the still image, and as large as an open one on the cube (#426)
  const standing = ({ small, large }: ClosedPlace) => {
    const { x: left, y: top, w: width, h: height } = still ? large : small;
    return { position: 'absolute', left, top, width, height } as const;
  };
  if (back && book.back) {
    // closed on its Back cover: the back Board, left of the spine as the Cover is right of it (#425)
    const { copies, blur } = book.back;
    const { large } = places.back;
    const at = standing(places.back);
    return (
      <span className="face-cover" data-back style={at}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the copy the curl loads */}
        <img
          src={pickForDevice(copies, Math.max(large.w, large.h)).url}
          alt=""
          style={{ backgroundImage: `url(${blur})` }}
        />
        {/* the band is as wide as on the Cover, whatever the Back cover's own width */}
        {book.end.spine && (
          <span
            className="linen"
            style={{ width: (book.end.spine.width * coverW * at.height) / places.front.small.h }}
          />
        )}
      </span>
    );
  }
  if (still && right === 0)
    return (
      <span className="face-cover" style={standing(places.front)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={copyUrl(book, 0, spread, box)} alt="" style={{ backgroundImage: `url(${book.blurs[0]})` }} />
        <Linen spine={book.end.spine} />
      </span>
    );
  // a Page as the curl's texture draws it; the Cover keeps its CSS "cover"
  const fill = (i: number) => {
    const v = book.pages[i]![0]!;
    return i > 0 && v.w && fillsPage(v.w / v.h, pageW / h) ? 'fill' : undefined;
  };
  const page = (i: number) =>
    i < book.pages.length ? (
      // the exact URL the curl loads, so a prefetched or already seen Page comes from the cache
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={copyUrl(book, i, spread, box)}
        alt=""
        style={{ backgroundImage: `url(${book.blurs[i]})`, objectFit: fill(i) }}
      />
    ) : (
      <EndCard {...book.end} still={still} />
    );
  // the Board's outline: the right half of a Spread until the Cover is turned (its back is the left half's Board, as
  // wide as the right one, #207)
  const from = !spread ? x : left === null ? x + w / 2 : x - board;
  const outline = { left: from, top: y - board, width: x + w + board - from, height: h + 2 * board };
  // the Board in the Cover's colour, and in its spine band's either side of the spine, as the curl draws it (#208)
  const main = endCardColours(book.end.tone)['--end-board'];
  const spine = (spread ? x + w / 2 : x) - from;
  const band = book.end.spine && {
    c: book.end.spine.colour,
    from: spine - book.end.spine.width * coverW,
    to: spine + book.end.spine.width * coverW,
  };
  const colour = band
    ? `linear-gradient(to right, ${main} ${band.from}px, ${band.c} ${band.from}px ${band.to}px, ${main} ${band.to}px)`
    : main;
  return (
    <div
      className="face-board"
      data-spread={(spread && left !== null) || undefined}
      data-closed={right === 0 || undefined}
      style={
        { ...outline, '--end-board': colour, '--spine': `${spine}px`, '--cover-w': `${coverW}px` } as CSSProperties
      }
    >
      {band && <BoardLinen spine={spine} width={Math.round(band.to - spine)} />}
      <div className="cube-page" style={{ width: w, height: h, left: x - from, top: board }}>
        {spread && (left === null ? <div /> : seeThrough ? <SeeThrough>{page(left)}</SeeThrough> : page(left))}
        {right === 0 ? (
          // the Cover is the front Board, the object the Shelf shows
          <span className="face-cover" style={{ left: from - x, top: -board, width: coverW, height: outline.height }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={copyUrl(book, 0, spread, box)} alt="" style={{ backgroundImage: `url(${book.blurs[0]})` }} />
            <Linen spine={book.end.spine} />
          </span>
        ) : (
          page(right)
        )}
      </div>
    </div>
  );
}
