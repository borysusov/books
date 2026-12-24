'use client';

import { DEFAULTS } from '@books/page-curl/config';
import { bookPlaces, fillsPage, openAt, type Box, type ClosedPlace } from '@books/page-curl/frame';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import type { BackBand, VerticalDrag } from '@books/page-curl/react';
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
import { loadPastedown } from '../../../../end-card';
import { boxOf, copyUrl } from '../../../../opening/face';
import { Linen, REDUCE, ScreenFade, useMedia, WIDE } from '../../../../opening/Opening';
import { pageOf, registerScreen, rememberPage } from '../../../../opening/position-memory';
import { endCardColours } from './tone';
import { cubeFaces, wheelSwitch, type Side } from './switch';
import { SwitchController, type Switching } from './switch-controller';
import { frameLoop } from './frame-loop';
import { scrollsText, wheelGesture } from '@books/page-curl/wheel';
import { onZoom, zoomed } from '@books/page-curl/zoom';

/** How long the Book lies still before the cube's faces are drawn: past a Turn, which nothing may disturb, ms. */
const LIES_STILL_MS = 900;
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
  /** The Switch the viewer has just taken over: its face stays under the canvas till that has been on the screen. */
  const [landing, setLanding] = useState<Switching | null>(null);
  /** The Book of the URL and title, and the Book in the viewer, as last written. */
  const at = useRef({ index: start, shown: start });
  // back on the Book of its URL whenever the Shelf shows (showShelf); in render, as a hidden Screen has no effects
  const [reset] = useState(() => () => {
    ctl.reset();
    at.current = { index: start, shown: start };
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

  /** Book `i` lies open: not closed on its Cover, nor on its Back cover. */
  const open = (i: number) => {
    const shown = pageOf(books[i]!.slug);
    return shown > 0 && shown <= books[i]!.pages.length;
  };
  /** The Pages Book `i` shows: its remembered ones; brought by a Switch from an open Book, never its Cover (#390). */
  const shows = (i: number, sw: Pick<Switching, 'from' | 'to'> | null) =>
    pageOf(books[i]!.slug) || (sw && i === sw.to && open(sw.from) ? 1 : 0);

  const closed = (n: number, i: number) => n === 0 || n > books[i]!.pages.length;
  /** The cube's side with Book `i` on it: a closed Book's fills the screen, as the Book does, an open one's the box. */
  const sideOf = (i: number, sw: Switching): Side => {
    const { w, h, room } = sw.box;
    return closed(shows(i, sw), i) && room
      ? { x: room.x + room.w / 2, y: room.y + room.h / 2, h: room.h }
      : { x: w / 2, y: h / 2, h };
  };

  /** The Switch on the cube's faces, as React last committed it, with its two sides. */
  const drawn = useRef<{ sw: Switching; from: Side; to: Side } | null>(null);
  /** Turns the drawn faces to `turn`; at rest one lies flat, as a 3D layer facing front is still resampled (#187). */
  const pose = (turn: number) => {
    if (!drawn.current) return;
    const { sw, from, to } = drawn.current;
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
    pose(switching.settled ? switching.dir : ctl.turn);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sides are the Switch's own, from where each Book was left
  }, [ctl, switching]);

  // the controls a large closed Book covers stay faded while the cube turns to another closed one; the viewer, which
  // marks them (`data-large`), takes its mark away for a Switch
  const covered = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!switching || covered.current === undefined) return;
    if (![switching.from, switching.to].every((i) => closed(shows(i, switching), i))) return;
    main.current?.querySelector<HTMLElement>('.book-stage')?.setAttribute('data-large', covered.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as above
  }, [switching, shown]);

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
    if (sw && !switching) covered.current = main.current?.querySelector<HTMLElement>('.book-stage')?.dataset.large;
    setIndex(ctl.index);
    setShown(ctl.shown);
    setSwitching(sw);
    if (sw) setLanding(null);
  };

  /** The cube's frames, while its spring runs or a queued Switch waits. */
  const run = () => {
    if (!ctl.moving) return;
    frames.start((dt) => {
      ctl.tick(dt);
      const was = drawn.current?.sw;
      const sw = ctl.switching;
      // the faces React shows, still the same: their turn now, flat in the very frame the spring lands (#187)
      if (was && (!sw || (sw.from === was.from && sw.to === was.to && sw.dir === was.dir))) {
        pose(sw ? (sw.settled ? sw.dir : ctl.turn) : 0);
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
    if (d.phase === 'move' && ctl.switching === drawn.current?.sw) pose(ctl.turn);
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

  /**
   * The faces wait painted (globals.css `.cube-face`), so a Switch starts with nothing to load, decode or paint: once the
   * viewer has its Book's Pages in and has lain still, every picture any Book can be switched to is loaded and decoded,
   * then the faces are drawn one by one. `box`: the Book's, which they are fitted in.
   */
  const [waiting, setWaiting] = useState<{ box: Box; faces: number } | null>(null);
  const pictures = useRef(new Map<string, HTMLImageElement>()); // kept, so the browser keeps them decoded
  const prepare = useEffectEvent(async (current: () => boolean) => {
    const box = viewBox();
    if (!box.w || !box.h) return;
    const urls = new Set<string>();
    for (const [i, b] of books.entries()) {
      const n = shows(i, { from: index, to: i });
      const count = b.pages.length;
      const step = wide ? 2 : 1;
      const at = [n, n - step, n + step].filter((k) => k >= 0 && k <= count).map((k) => openAt(k, count, wide));
      for (const k of new Set([0, ...at.flatMap(({ left, right }) => [left ?? right, right])]))
        if (k < count) urls.add(copyUrl(b, k, wide, box));
      if (b.back) urls.add(backUrl(b, wide, box));
    }
    for (const url of pictures.current.keys()) if (!urls.has(url)) pictures.current.delete(url);
    for (const b of books) if (b.end.pastedown) void loadPastedown(b.end.pastedown);
    await Promise.all(
      [...urls].map((url) => {
        const img = pictures.current.get(url) ?? new Image();
        if (!pictures.current.has(url)) {
          pictures.current.set(url, img);
          img.src = url;
        }
        return img.decode().catch(() => pictures.current.delete(url));
      }),
    );
    for (let faces = 1; faces <= books.length; faces++) {
      if (!current() || ctl.switching) return;
      setWaiting((w) => ({ box, faces: Math.max(faces, w?.faces ?? 0) }));
      await new Promise((done) => setTimeout(done, 100));
    }
  });
  /** Prepares once the Book has lain still from now on. */
  const prepareSoon = useRef(() => {});
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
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

  useEffect(() => {
    if (!landing) return;
    const timer = setTimeout(() => setLanding(null), LANDING_MS);
    return () => clearTimeout(timer);
  }, [landing]);
  useLayoutEffect(() => {
    if (switching || landing) return;
    for (const el of faces.current.values()) el.style.opacity = '0';
  }, [switching, landing]);

  // the viewer has the incoming Book's pages in: the curl takes over from the cube's static face
  const onReady = useCallback(() => {
    const was = ctl.switching;
    ctl.ready();
    if (was && !ctl.switching) setLanding(was);
    setSwitching(ctl.switching);
    prepareSoon.current();
  }, [ctl]);

  const book = books[index]!;
  const translated = book.texts.titleTranslation[content];
  const viewing = books[shown]!;
  const onCube = switching ?? landing;
  const face = (i: number, box: Box, n = shows(i, switching)) => (
    <Face book={books[i]!} shown={n} spread={wide} box={box} decoded={!!onCube} />
  );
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
        <div ref={main} className="book-main" data-switching={switching ? '' : undefined}>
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
                  {face(
                    i,
                    box,
                    shows(i, onCube && (i === onCube.from || i === onCube.to) ? onCube : { from: index, to: i }),
                  )}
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
            back={viewing.back}
            end={viewing.end}
            switching={!!switching}
            counterBook={
              switching ? { shown: shows(index, switching), pages: book.pages.length, hasBack: !!book.back } : undefined
            }
            onReady={onReady}
            onVerticalDrag={onVerticalDrag}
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

/**
 * A static image of what the viewer shows of a Book with `shown` Pages shown (0: the Cover, one past the End card: the Back cover), placed in `box` as the
 * curl places it: its root is the Board's outline. A cube face, or the Book's still image under the curl: one drawing.
 * `decoded`: its pictures are in and decoded, so it is painted with them, never first with their blur placeholders.
 */
function Face({
  book,
  shown,
  spread,
  box,
  decoded,
}: {
  book: ScreenBook;
  shown: number;
  spread: boolean;
  box: Box;
  decoded?: boolean;
}) {
  const decoding = decoded ? 'sync' : undefined;
  const { left, right, seeThrough, back } = openAt(shown, book.pages.length, spread, !!book.back);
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
        {/* eslint-disable-next-line @next/next/no-img-element -- the copy the curl loads */}
        <img
          src={pickForDevice(copies, Math.max(large.w, large.h)).url}
          alt=""
          style={{ backgroundImage: `url(${blur})` }}
        />
        {band && <span className="linen" style={{ width: `${band.width * 100}%` }} />}
      </span>
    );
  }
  if (right === 0)
    return (
      <span className="face-cover" style={standing(places.front)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={copyUrl(book, 0, spread, box)}
          alt=""
          decoding={decoding}
          style={{ backgroundImage: `url(${book.blurs[0]})` }}
        />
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
        key={i} // another Page is another picture, never the last one's till it is in
        src={copyUrl(book, i, spread, box)}
        alt=""
        decoding={decoding}
        style={{ backgroundImage: `url(${book.blurs[i]})`, objectFit: fill(i) }}
      />
    ) : (
      <EndCard {...book.end} still />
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
