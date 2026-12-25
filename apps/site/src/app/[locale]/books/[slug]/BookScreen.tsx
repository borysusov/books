'use client';

import { DEFAULTS } from '@books/page-curl/config';
import { bookPlaces, fillsPage, openAt, type Box, type ClosedPlace } from '@books/page-curl/frame';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import type { BackBand, VerticalDrag } from '@books/page-curl/react';
import type { Book, Crop, PageImage } from '@books/books';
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
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { BookInfo } from '../../../../components/BookInfo';
import { LanguageSwitcher } from '../../../../components/LanguageSwitcher';
import Link from 'next/link';
import { useLocaleSwitch } from '../../../../i18n/LocaleProvider';
import { ownerLocale } from '../../../../i18n/routing';
import { BookViewer, EndCard, forBook, type End } from './BookViewer';
import { loadPastedown } from '../../../../end-card';
import { boxOf, copyUrl } from '../../../../opening/face';
import { keepPictures, loadPicture, Picture } from '../../../../opening/Picture';
import { Linen, PHONE, REDUCE, ScreenFade, useMedia, WIDE } from '../../../../opening/Opening';
import { pageOf, registerScreen, shelfSeen } from '../../../../opening/position-memory';
import { boardColours } from './tone';
import { cubeFaces, cubePath, wheelSwitch, type Side } from './switch';
import { SwitchController, type Switching } from './switch-controller';
import type { PageText } from './PageTexts';
import { PhoneBook } from './PhoneBook';
import { wishedTurn } from './wish';
import { frameLoop } from './frame-loop';
import { scrollsText, swipeAxis, wheelGesture } from '@books/page-curl/wheel';
import { onZoom, zoomed } from '@books/page-curl/zoom';

/** How long the Book lies still before the cube's faces are drawn: past a Turn, which nothing may disturb, ms. */
const LIES_STILL_MS = 900;
/** How long after a landing the viewer gets its Book: with another press by then, the cube turns on with no viewer built between, ms. */
const NO_PRESS_MS = 100;
/** How long the cube's face stays under the viewer that takes over from it, ms. */
const LANDING_MS = 150;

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
  back?: { copies: ImageVariant[]; blur: string; aspect: number; band?: BackBand };
  /** A Page's width / height (the Cover may differ a little, and is fitted inside). */
  aspect: number;
  /** The Page beside the End card in a Spread: the endpaper's left half (#459). */
  lastBack?: number;
  /** Each Page's Crops, `bars` and `sides`, the Cover's place empty: what a phone shows (PhoneBook.tsx). */
  crops: (Crop[] | undefined)[];
  bars: ([string, string][] | undefined)[];
  sides: ([string, string] | undefined)[];
  /** Each picture's text for a screen reader (#438), by `openAt`'s numbers: the Cover, the Pages, none for the End card, the Back cover. */
  pageTexts: (PageText | undefined)[];
  end: End;
};

/**
 * The Book screen: top bar, Title rows, the Book, and the Book dots; in a small window the Title rows are for screen readers
 * only and the dots stand beside ‹ n / m › (globals.css, #437). A Switch (dots, ↑/↓, a vertical drag or wheel) moves to another Book in place, like a cube
 * turning on a spring, and replaces the URL, so Back still returns to the home screen.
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

function FullBookScreen({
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
  /** The Switch the viewer has just taken over: its face stays under the canvas till that has been on the screen. */
  const [landing, setLanding] = useState<Switching | null>(null);
  /** The Book of the URL and title, and the Book in the viewer, as last written. */
  const at = useRef({ index: start, shown: start });
  /** The viewer has its Book's Pages in: a Switch back to that Book has nothing to wait for. */
  const viewerReady = useRef(false);
  /** Gives the viewer its Book, NO_PRESS_MS after the landing. */
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** A finger moved the cube last: no hold then, as a drag that starts before the viewer is ready is skipped. */
  const dragged = useRef(false);
  /** Prepares once the Book has lain still from now on. */
  const prepareSoon = useRef(() => {});
  const [wish] = useState(wishedTurn);
  // back on the Book of its URL whenever the Shelf shows (showShelf); in render, as a hidden Screen has no effects
  const [reset] = useState(() => () => {
    ctl.reset();
    at.current = { index: start, shown: start };
    viewerReady.current = false;
    clearTimeout(hold.current);
    wish.drop();
    setIndex(start);
    setShown(start);
    setSwitching(null);
    setLanding(null);
  });
  registerScreen(reset);
  useEffect(() => ctl.setReduce(reduce), [ctl, reduce]);
  const main = useRef<HTMLDivElement>(null);
  /** The cube's faces, each Book's own element for as long as it is on the Shelf's near side: painted once, then moved. */
  const faces = useRef(new Map<number, HTMLElement>());
  // the Book's still image lies in its box from the viewer's first render on, before there is a canvas (#291)
  const bookBox = () => main.current?.querySelector('.book-still, .book-closed');
  const viewBox = (): Box => {
    const el = bookBox();
    return el ? boxOf(el) : { w: 0, h: 0 };
  };
  /** The cube's frames; a Book screen hidden mid-Switch stops them, and the next Switch there runs them again. */
  const [frames] = useState(frameLoop);
  useEffect(() => () => frames.stop(), [frames]);

  /** The Pages Book `i` shows: as its reader left it. A Switch never opens or closes a Book (#426). */
  const shows = (i: number) => pageOf(books[i]!.slug);

  const closed = (n: number, i: number) => n === 0 || n > books[i]!.pages.length;
  /** The cube's side with Book `i` on it: a closed Book's fills the screen, as the Book does, an open one's the box. */
  const sideOf = (i: number, sw: Switching): Side => {
    const { w, h, room } = sw.box;
    return closed(shows(i), i) && room
      ? { x: room.x + room.w / 2, y: room.y + room.h / 2, h: room.h }
      : { x: w / 2, y: h / 2, h };
  };

  /** The Switch on the cube's faces, as React last committed it, with its two sides. */
  const drawn = useRef<{ sw: Switching; from: Side; to: Side } | null>(null);
  /** The browser's own run of the drawn faces' turn (`cubePath`), and how far of it `ctl` has been told, ms. */
  const course = useRef<{ sw: Switching; runs: Animation[]; told: number; since: number } | null>(null);
  const stopRuns = () => {
    course.current?.runs.forEach((a) => a.cancel());
    course.current = null;
  };
  /** Hands the rest of the running turn to the browser, from where `ctl` has it now. */
  const runTurn = () => {
    const [d, now] = [drawn.current, ctl.course];
    if (!d || !now || d.sw !== ctl.switching) return;
    const path = cubePath(now.spring, now.target, now.quick, d.sw.dir, d.from, d.to);
    const before = course.current?.runs ?? [];
    const runs = (
      [
        ['from', d.sw.from],
        ['to', d.sw.to],
      ] as const
    ).flatMap(([side, i]) => {
      const el = faces.current.get(i);
      return el ? [el.animate(path[side], { duration: path.duration, fill: 'forwards' })] : [];
    });
    before.forEach((a) => a.cancel());
    for (const [i, el] of faces.current) if (i !== d.sw.from && i !== d.sw.to) el.style.opacity = '0';
    course.current = { sw: d.sw, runs, told: 0, since: performance.now() };
  };
  /** Seconds the browser has run the turn since last asked: none until React has drawn the faces and it has begun. */
  const ran = () => {
    const c = course.current;
    if (!c || c.sw !== ctl.switching) return 0;
    const start = c.runs[0]?.startTime;
    // not begun after so long (a face not laid out): by the clock, or the cube would never land
    if (typeof start !== 'number' && performance.now() - c.since < 300) return 0;
    const at = typeof start === 'number' ? Number(document.timeline.currentTime) - start : performance.now() - c.since;
    const dt = Math.max(0, at - c.told);
    c.told += dt;
    return dt / 1000;
  };
  useEffect(() => stopRuns, []);

  /** Turns the drawn faces to `turn`; at rest one lies flat, as a 3D layer facing front is still resampled (#187). */
  const pose = (turn: number) => {
    if (!drawn.current) return;
    const { sw, from, to } = drawn.current;
    stopRuns();
    const at = cubeFaces(turn, sw.dir, from, to);
    for (const [i, el] of faces.current) {
      const transform = i === sw.from ? at.from : i === sw.to ? at.to : null;
      el.style.opacity = transform ? '1' : '0';
      if (transform) el.style.transform = transform;
    }
  };
  // a new Switch: its turn once React has drawn its faces, never on the ones of the Switch before
  useLayoutEffect(() => {
    if (!switching) return;
    drawn.current = { sw: switching, from: sideOf(switching.from, switching), to: sideOf(switching.to, switching) };
    if (ctl.moving && ctl.switching === switching) runTurn();
    else pose(switching.settled ? switching.dir : ctl.turn);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sides are the Switch's own, from where each Book was left
  }, [ctl, switching]);

  /**
   * The controls the large closed Book covered as the Switch began (`data-large`): they stay faded while the cube turns to
   * another closed one. The viewer marks them, and takes its mark away for a Switch.
   */
  const [covered, setCovered] = useState<string>();
  const stillCovered =
    switching && [switching.from, switching.to].every((i) => closed(shows(i), i)) ? covered : undefined;
  useLayoutEffect(() => {
    if (stillCovered === undefined) return;
    main.current?.querySelector<HTMLElement>('.book-stage')?.setAttribute('data-large', stillCovered);
  }, [switching, stillCovered]);

  /** Show what the controller says: the URL and title, the Books, the cube; Next.js keeps its router in step. */
  const sync = () => {
    if (ctl.switching?.settled && ctl.shown === at.current.shown && viewerReady.current) {
      // round to the Book the viewer never left: it takes over at once
      setLanding(ctl.switching);
      ctl.ready();
      prepareSoon.current();
    }
    const sw = ctl.switching;
    if (ctl.index !== at.current.index) {
      at.current.index = ctl.index;
      history.replaceState(null, '', `/${locale}${edit ? '/edit' : ''}/books/${books[ctl.index]!.slug}`);
      document.title = books[ctl.index]!.title;
    }
    if (sw && !switching) setCovered(main.current?.querySelector<HTMLElement>('.book-stage')?.dataset.large);
    setIndex(ctl.index);
    setSwitching(sw);
    if (sw) setLanding(null);
    clearTimeout(hold.current);
    if (ctl.shown === at.current.shown) return;
    const give = () => {
      at.current.shown = ctl.shown;
      viewerReady.current = false;
      setShown(ctl.shown);
    };
    if (!sw || dragged.current || wish.waits()) give();
    else if (!ctl.moving) hold.current = setTimeout(give, NO_PRESS_MS);
  };

  /** The cube's frames, while its spring runs or a queued Switch waits. */
  const run = () => {
    if (!ctl.moving) return;
    frames.start(() => {
      ctl.tick(ran());
      const was = drawn.current?.sw;
      const sw = ctl.switching;
      // the faces React shows, still the same: flat in the very frame the spring lands (#187)
      if (was && !ctl.moving && (!sw || (sw.from === was.from && sw.to === was.to && sw.dir === was.dir))) {
        pose(sw ? sw.dir : 0);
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
    dragged.current = false;
    wish.drop(); // it was for the Book the screen now leaves
    if (typeof to === 'number') ctl.request(to, viewBox());
    else ctl.step(to.step, viewBox());
    runTurn(); // turned round, or hurried: the same faces
    sync();
    run();
  };

  const onVerticalDrag = (d: VerticalDrag) => {
    dragged.current = true;
    wish.drop();
    ctl.drag(d, viewBox());
    sync();
    // following the finger: the cube React shows takes the turn now
    if (d.phase === 'move' && ctl.switching === drawn.current?.sw && !ctl.moving) pose(ctl.turn);
    run();
  };

  // a press on the Book while the cube stands in for the viewer: a click Turns as on the viewer, a swipe Switches or Turns
  const early = useRef<{ id: number; x: number; y: number } | null>(null);
  const onEarlyDown = (e: ReactPointerEvent) => {
    const control = (e.target as Element).closest('a, button, [contenteditable]');
    early.current =
      ctl.switching && e.isPrimary && e.button === 0 && !control && !zoomed()
        ? { id: e.pointerId, x: e.clientX, y: e.clientY }
        : null;
  };
  const onEarlyUp = (e: ReactPointerEvent) => {
    const from = early.current;
    early.current = null;
    if (from?.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    if (Math.hypot(dx, dy) > DEFAULTS.dragThreshold) {
      if (Math.abs(dy) > Math.abs(dx)) switchTo({ step: dy < 0 ? 1 : -1 });
      else wish.ask(dx < 0 ? 1 : -1);
      return;
    }
    const n = shows(ctl.index);
    const at = bookBox()?.getBoundingClientRect();
    if (!at) return;
    if (closed(n, ctl.index)) wish.ask(n === 0 ? 1 : -1);
    else if (e.clientX > at.left && e.clientX < at.right) wish.ask(e.clientX > at.left + at.width / 2 ? 1 : -1);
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
    const { axis, d } = swipeAxis(e); // of every event, or a swipe's start is missed
    if (!forBook(e) || zoomed()) return;
    if (axis ? axis === 'x' : Math.abs(e.deltaY) < Math.abs(e.deltaX)) {
      // while the cube stands in for the viewer a swipe on the Book waits for it, as a click does; off the Book it is the
      // browser's: back and forward
      const on = e.target as Element;
      if (!(ctl.switching ?? switching) || !main.current?.contains(on) || on.closest('.book-turns, .book-dots')) return;
      e.preventDefault();
      if (axis) wish.swipe(d, e.timeStamp);
      return;
    }
    if (scrollsText(e.target)) return; // the End card's text scrolls (#439)
    e.preventDefault(); // the browser must not pull the page (#391)
    if (!axis) return;
    const step = wheelSwitch(wheel.current, 0, d, e.timeStamp);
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

  /**
   * The faces wait painted (globals.css `.cube-face`), so a Switch starts with nothing to load, decode or paint: once the
   * viewer has its Book's Pages in and has lain still, every picture any Book can be switched to is loaded and decoded,
   * then the faces are drawn one by one. `box`: the Book's, which they are fitted in.
   */
  const [waiting, setWaiting] = useState<{ box: Box; faces: number } | null>(null);
  /** Loads and decodes every picture a Switch from here can show, and gives the Book's box; none before it has one. */
  const loadPictures = useEffectEvent(async () => {
    const box = viewBox();
    if (!box.w || !box.h) return;
    const urls = new Set<string>();
    for (const [i, b] of books.entries()) {
      const n = shows(i);
      const count = b.pages.length;
      const step = wide ? 2 : 1;
      const at = [n, n - step, n + step]
        .filter((k) => k >= 0 && k <= count)
        .map((k) => leaves({ ...b, back: undefined }, k, wide));
      for (const k of new Set([0, ...at.flatMap(({ left, right }) => [left ?? right, right])]))
        if (k < count) urls.add(copyUrl(b, k, wide, box));
      if (b.back) urls.add(backUrl(b, wide, box));
    }
    keepPictures(urls);
    for (const b of books) if (b.end.pastedown) void loadPastedown(b.end.pastedown);
    await Promise.all([...urls].map((url) => loadPicture(url)));
    return box;
  });
  /** A face stands in for the viewer, as React last drew it: on a slow device well after `ctl` is done with the Switch. */
  const standing = useRef(false);
  const prepare = useEffectEvent(async (current: () => boolean) => {
    const box = await loadPictures();
    if (!box) return;
    for (let n = 1; n <= books.length; n++) {
      while (standing.current && current() && !ctl.switching) await new Promise((done) => requestAnimationFrame(done));
      if (!current() || ctl.switching) return;
      setWaiting((w) => ({ box, faces: Math.max(n, w?.faces ?? 0) }));
      // the browser draws nothing at opacity 0, and would in the middle of the turn: 1/255 for a moment, unseen, and it
      // keeps what it drew. Each in its turn, so a new drawing never holds up the page
      await new Promise((done) => requestAnimationFrame(done));
      const el = ctl.switching || standing.current ? undefined : faces.current.get(n - 1);
      if (el) el.style.opacity = '0.004';
      await new Promise((done) => setTimeout(done, 100));
      if (el && !ctl.switching) el.style.opacity = '0';
    }
  });
  /** Loads the pictures at once, the first time: on a page load no Opening runs that it could slow (#425). */
  const loadNow = useRef(() => {});
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    loadNow.current = () => {
      loadNow.current = () => {};
      if (!shelfSeen()) void loadPictures();
    };
    prepareSoon.current = () => {
      clearTimeout(timer);
      const id = setTimeout(() => void prepare(() => timer === id), LIES_STILL_MS);
      timer = id;
    };
    // the faces are fitted in the Book's box: again in a new one
    let first = true;
    const resize = new ResizeObserver(() => {
      if (!first) prepareSoon.current();
      first = false;
    });
    if (main.current) resize.observe(main.current);
    return () => {
      resize.disconnect();
      clearTimeout(timer);
      timer = undefined;
    };
  }, []);

  // a Turn right after a landing: the cube's face would show through it
  const onTurn = useCallback(() => {
    setLanding(null);
    prepareSoon.current(); // the Book's face shows another Page now: drawn once it lies still, not as the cube turns
  }, []);
  useEffect(() => {
    if (!landing) return;
    const timer = setTimeout(() => setLanding(null), LANDING_MS);
    return () => clearTimeout(timer);
  }, [landing]);
  useLayoutEffect(() => {
    standing.current = !!(switching || landing);
    if (standing.current) return;
    for (const el of faces.current.values()) el.style.opacity = '0';
  }, [switching, landing]);

  // the viewer has the incoming Book's pages in: the curl takes over from the cube's static face
  const onReady = useCallback(() => {
    viewerReady.current = true;
    // one still up while the next Book waits for it (NO_PRESS_MS): not this Book's
    if (at.current.shown !== ctl.shown) return;
    const was = ctl.switching;
    ctl.ready();
    if (was && !ctl.switching) setLanding(was);
    setSwitching(ctl.switching);
    loadNow.current(); // a Switch may come before the Book has lain still
    prepareSoon.current();
  }, [ctl]);

  const book = books[index]!;
  const translated = book.texts.titleTranslation[content];
  const viewing = books[shown]!;
  const onCube = switching ?? landing;
  const face = (i: number, box: Box) => <Face book={books[i]!} shown={shows(i)} spread={wide} box={box} />;
  const box = onCube?.box ?? waiting?.box;
  /** The Books on the cube: the two that turn, and those that wait, as they would come from the Book the screen is on. */
  const sides = !box
    ? []
    : [...books.keys()].filter((i) => i === onCube?.from || i === onCube?.to || (waiting && i < waiting.faces));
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
        <div
          ref={main}
          className="book-main"
          data-switching={switching ? '' : undefined}
          onPointerDown={onEarlyDown}
          onPointerUp={onEarlyUp}
          onPointerCancel={() => (early.current = null)}
        >
          {box && (
            <CubeStage at={bookBox} box={box} switching={onCube}>
              {sides.map((i) => (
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
                  {face(i, box)}
                </div>
              ))}
            </CubeStage>
          )}
          <BookViewer
            key={viewing.slug}
            slug={viewing.slug}
            cover={viewing.cover}
            aspect={viewing.aspect}
            pages={viewing.pages}
            blurs={viewing.blurs}
            back={viewing.back}
            lastBack={viewing.lastBack}
            end={viewing.end}
            pageTexts={viewing.pageTexts}
            language={viewing.language}
            switching={!!switching}
            covered={stillCovered}
            counterBook={
              switching ? { shown: shows(index), pages: book.pages.length, hasBack: !!book.back } : undefined
            }
            onReady={onReady}
            onVerticalDrag={onVerticalDrag}
            wish={wish}
            onTurn={onTurn}
            face={(box) => face(shown, box)}
          />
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

/** The Back cover's web copy the curl loads: the closed Book's, which is large (#426). */
const backUrl = (book: ScreenBook, spread: boolean, box: Box) => {
  const { aspect, back } = book;
  const { large } = bookPlaces({ aspect, backAspect: back!.aspect }, box, spread).back;
  return pickForDevice(back!.copies, Math.max(large.w, large.h)).url;
};

/** The cube's place: over the Book's box, whose element `at` finds. `.cube` only while it stands in for the viewer. */
function CubeStage({
  at,
  box,
  switching,
  children,
}: {
  at: () => Element | null | undefined;
  box: Box;
  switching: Switching | null;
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
      className={switching ? 'cube-stage cube' : 'cube-stage'}
      style={{ width: box.w, height: box.h }}
      aria-hidden
      inert
    >
      {children}
    </div>
  );
}

/** What lies open with `shown` Pages of a Book shown: beside the End card the endpaper's left half, where the Book has it (#459). */
const leaves = (book: ScreenBook, shown: number, spread: boolean) => {
  const open = openAt(shown, book.pages.length, spread, !!book.back);
  return open.seeThrough && book.lastBack !== undefined ? { ...open, left: book.lastBack, seeThrough: false } : open;
};

/**
 * A static image of what the viewer shows of a Book with `shown` Pages shown (0: the Cover, one past the End card: the Back cover), placed in `box` as the
 * curl places it: its root is the Board's outline. A cube face, or the Book's still image under the curl: one drawing.
 */
function Face({ book, shown, spread, box }: { book: ScreenBook; shown: number; spread: boolean; box: Box }) {
  const { left, right, seeThrough, back } = leaves(book, shown, spread);
  const shapes = { aspect: book.aspect, coverAspect: book.cover.w / book.cover.h, backAspect: book.back?.aspect };
  const places = bookPlaces(shapes, box, spread);
  const { w, h, x, y, board, pageW } = places.fit;
  // the Cover: as tall as the Board's outline, the whole image across from the spine (#198), never short of the Board (#295)
  const coverW = places.front.small.w;
  // a closed Book is large (#426)
  const standing = ({ large: { x: left, y: top, w: width, h: height } }: ClosedPlace) =>
    ({ position: 'absolute', left, top, width, height }) as const;
  if (back && book.back) {
    // closed on its Back cover: the back Board, left of the spine as the Cover is right of it (#425)
    const { copies, blur, band } = book.back;
    const { large } = places.back;
    const at = standing(places.back);
    return (
      <span className="face-cover" data-back={band?.side ?? 'plain'} style={at}>
        <Picture key={`${book.slug}/back`} source={pickForDevice(copies, Math.max(large.w, large.h)).url} blur={blur} />
        {band && <span className="linen" style={{ width: `${band.width * 100}%` }} />}
      </span>
    );
  }
  if (right === 0)
    return (
      <span className="face-cover" style={standing(places.front)}>
        <Picture key={`${book.slug}/0`} source={copyUrl(book, 0, spread, box)} blur={book.blurs[0]!} />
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
      <Picture key={`${book.slug}/${i}`} source={copyUrl(book, i, spread, box)} blur={book.blurs[i]!} fit={fill(i)} />
    ) : (
      <EndCard {...book.end} still />
    );
  // the Board's outline: the right half of a Spread until the Cover is turned (its back is the left half's Board, as
  // wide as the right one, #207)
  const from = !spread ? x : left === null ? x + w / 2 : x - board;
  const outline = { left: from, top: y - board, width: x + w + board - from, height: h + 2 * board };
  // the Board in the Cover's colour left of the spine and the Back cover's right of it (#468), and in the spine band's
  // either side of it, as the curl draws it (#208)
  const main = boardColours(book.end);
  const spine = (spread ? x + w / 2 : x) - from;
  const band = book.end.spine && {
    c: book.end.spine.colour,
    from: spine - book.end.spine.width * coverW,
    to: spine + book.end.spine.width * coverW,
  };
  const middle = band
    ? `${main.left} ${band.from}px, ${band.c} ${band.from}px ${band.to}px, ${main.right} ${band.to}px`
    : `${main.left} ${spine}px, ${main.right} ${spine}px`;
  const colour = band || main.left !== main.right ? `linear-gradient(to right, ${middle})` : main.left;
  return (
    <div
      className="face-board"
      data-spread={(spread && left !== null) || undefined}
      style={
        { ...outline, '--end-board': colour, '--spine': `${spine}px`, '--cover-w': `${coverW}px` } as CSSProperties
      }
    >
      {band && <BoardLinen spine={spine} width={Math.round(band.to - spine)} />}
      <div className="cube-page" style={{ width: w, height: h, left: x - from, top: board }}>
        {spread && (left === null ? <div /> : seeThrough ? <SeeThrough>{page(left)}</SeeThrough> : page(left))}
        {page(right)}
      </div>
    </div>
  );
}
