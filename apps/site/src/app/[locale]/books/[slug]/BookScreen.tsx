'use client';

import { DEFAULTS } from '@books/page-curl/config';
import { coverWidth, fillsPage, fitPage, openAt, type Box } from '@books/page-curl/frame';
import type { ImageVariant } from '@books/page-curl/pick';
import type { VerticalDrag } from '@books/page-curl/react';
import type { Book, PageImage } from '@books/books';
import { EditableText, EditBar, useLatestText } from '@books/editor';
import { Button, buttonVariants } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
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
import {
  BookViewer,
  EndCard,
  forBook,
  REDUCE,
  remembered,
  ScreenFade,
  screenResets,
  useMedia,
  WIDE,
  type End,
} from './BookViewer';
import { copyUrl } from './face';
import { endCardColours } from './tone';
import { BOUNCE, completes, stepSwitch, wheelSwitch, type Spring } from './switch';
import { wheelGesture } from '@books/page-curl/wheel';

/** What the Book screen needs of a Book; the server sends every Book on the Shelf, in Shelf order. */
export type ScreenBook = {
  slug: string;
  /** The printed Title, in the Book language (ADR-0005). */
  title: string;
  language: 'be' | 'ru';
  layout: 'single' | 'spread';
  /** The Owner text in every Site language: the screen shows the Site language's, and switches it in place (#188). */
  texts: Pick<Book, 'titleTranslation' | 'description'>;
  /** The Cover as the Shelf shows it: the closed Book (#11). */
  cover: PageImage;
  /** Page images, Cover first, each as its web copies (smallest first), and the blur placeholder of each. */
  pages: ImageVariant[][];
  blurs: string[];
  /** A Page's width / height (the Cover may differ a little, and is fitted inside). */
  aspect: number;
  end: End;
};

/**
 * A Switch in progress: the cube turns from Book `from` to Book `to` (`to === from`: the bounce at the first or last
 * Book). Once `settled`, the incoming face stays in place of the viewer until the viewer has that Book's pages in.
 * `box`: the Book's box (the viewer's) when the Switch starts; the faces are fitted in it.
 */
type Switching = { from: number; to: number; dir: 1 | -1; settled: boolean; box: Box };

/**
 * The Book screen: top bar, Title rows, the Book, and the Book dots; on a phone only the Book and the back arrow show
 * (globals.css, #211). A Switch (dots, ↑/↓, a vertical drag or wheel) moves to another Book in place, like a cube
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
  /** The Book the screen is on (Title rows, dots, URL). */
  const [index, setIndex] = useState(start);
  /** The Book in the viewer: it changes only once the cube has settled, so the rest of a Book loads after it. */
  const [shown, setShown] = useState(start);
  const [switching, setSwitching] = useState<Switching | null>(null);
  /** The last Switch left an open Book: the Book it landed on opens as it arrives, if it is closed (#238). */
  const [opens, setOpens] = useState(false);
  // back on the Book of its URL whenever the Shelf shows (ForgetPositions); in render, as a hidden Screen has no effects
  const [reset] = useState(() => () => {
    setIndex(start);
    setShown(start);
    setSwitching(null);
    setOpens(false);
  });
  screenResets.add(reset);
  const cube = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  // the canvas, else the cube in its place: the frame a Switch settles the viewer of its Book has no canvas yet, and a
  // Switch queued behind it starts then (#291)
  const viewBox = (): Box => {
    const r = main.current?.querySelector('.book-view, .cube')?.getBoundingClientRect();
    return { w: r?.width ?? 0, h: r?.height ?? 0 };
  };
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  /** The running spring's target, so a reversal can turn the cube back from where it is. */
  const target = useRef(0);

  /**
   * Run the cube on the spring from `s` to `to` (0: back to `sw.from`, `sw.dir`: on to `sw.to`). Under reduced
   * motion the cube jumps there: on a change, the incoming face stands in until the viewer is ready.
   */
  const spin = (sw: Omit<Switching, 'settled'>, s: Spring, to: number) => {
    target.current = to;
    const settle = () => {
      if (target.current === 0) return setSwitching(null);
      setSwitching({ ...sw, settled: true });
      setShown(sw.to);
      setOpens((remembered.get(books[sw.from]!.slug) ?? 0) > 0);
    };
    if (reduce) return settle();
    setSwitching({ ...sw, settled: false });
    let last = performance.now();
    const frame = (now: number) => {
      const done = stepSwitch(s, target.current, (now - last) / 1000);
      last = now;
      cube.current?.style.setProperty('--turn', String(s.x));
      if (!done) {
        raf.current = requestAnimationFrame(frame);
        return;
      }
      // flat in this very frame: a 3D layer at rest is still resampled, a px off and soft, so the change to the
      // flat Book would show a frame after the motion ends (#187)
      if (cube.current) cube.current.dataset.rest = target.current === 0 ? 'from' : 'to';
      settle();
    };
    raf.current = requestAnimationFrame(frame);
  };

  /** The screen moves to Book `to`; Next.js keeps its router in step with a direct `replaceState`. */
  const go = (to: number) => {
    setIndex(to);
    history.replaceState(null, '', `/${locale}${edit ? '/edit' : ''}/books/${books[to]!.slug}`);
    document.title = books[to]!.title;
  };

  /** A Switch asked for while the cube turns: it runs once the cube settles. Only the last one is kept. */
  const pending = useRef<number | null>(null);

  /**
   * Switch to Book `to`; past the first or last Book, bounce. One Switch at a time: while the cube turns, going back
   * to either of its Books turns it there from where it is, anything else waits for it to settle.
   */
  const switchTo = (to: number) => {
    if (drag.current === 'own' || to === index) return;
    if (switching && !switching.settled) {
      const { from, to: next, dir } = switching;
      if (from === next || (to !== from && to !== next)) return void (pending.current = to);
      pending.current = null;
      target.current = to === next ? dir : 0;
      return go(to);
    }
    const dir = to > index ? 1 : -1;
    const sw = { from: index, to, dir, box: viewBox() } as const;
    // no bounce while the incoming Book loads: its static face must stay until the viewer has it
    if (!books[to]) return switching ? undefined : spin({ ...sw, to: index }, { x: 0, v: dir * BOUNCE }, 0);
    go(to);
    spin(sw, { x: 0, v: 0 }, dir);
  };

  /**
   * A vertical drag owns the cube from its first move to its release; one that starts during a Switch or its loading
   * is skipped to its release, also once the Switch is over.
   */
  const drag = useRef<'own' | 'skip' | null>(null);
  /** The cube follows the finger: a drag of the Book's height is a quarter turn, held back past the first or last Book. */
  const onVerticalDrag = (d: VerticalDrag) => {
    const owner = drag.current ?? (switching ? 'skip' : 'own');
    drag.current = d.phase === 'move' ? owner : null;
    if (owner === 'skip') return;
    const box = viewBox();
    // up: the next Book comes up from below; at most a quarter turn, however far the finger goes
    const x = Math.max(-1, Math.min(1, -d.dy / box.h));
    const v = -d.vy / box.h;
    const dir = x < 0 ? -1 : 1;
    const to = books[index + dir] ? index + dir : index;
    const done = d.phase === 'release' && to !== index && completes(x, v);
    if (reduce) return done ? switchTo(to) : undefined; // no following the finger: an instant change on release
    const sw = { from: index, to, dir, box } as const;
    const turn = to === index ? x / (3 + Math.abs(x)) : x;
    if (d.phase === 'move') {
      setSwitching((s) => (s && s.to === to && s.dir === dir ? s : { ...sw, settled: false }));
      cube.current?.style.setProperty('--turn', String(turn));
      return;
    }
    if (done) go(to);
    spin(sw, { x: turn, v: to === index ? 0 : v }, done ? dir : 0);
  };

  // a Switch asked for while the cube turned runs once it settles
  const flush = useEffectEvent(() => {
    const to = pending.current;
    pending.current = null;
    if (to !== null) switchTo(to);
  });
  useEffect(() => {
    if (!switching || switching.settled) flush();
  }, [switching]);

  // one wheel / trackpad gesture Switches one Book (docs/plan.md "Switch input")
  const wheel = useRef(wheelGesture());
  const onWheel = useEffectEvent((e: WheelEvent) => {
    if (!forBook(e)) return;
    const k = e.deltaMode === 1 ? 16 : 1; // lines → px
    const step = wheelSwitch(wheel.current, e.deltaX * k, e.deltaY * k, e.timeStamp);
    if (step) switchTo(index + step);
  });
  useEffect(() => {
    const listener = (e: WheelEvent) => onWheel(e);
    window.addEventListener('wheel', listener);
    return () => window.removeEventListener('wheel', listener);
  }, []);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!forBook(e)) return;
    if (e.key === 'ArrowDown') switchTo(index + 1);
    else if (e.key === 'ArrowUp') switchTo(index - 1);
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // the neighbours' Cover and first Page, so their face is ready when a Switch starts
  useEffect(() => {
    const box = viewBox();
    for (const b of [books[index - 1], books[index + 1]]) {
      for (const i of b ? [0, 1] : []) new Image().src = copyUrl(b!, i, b!.layout === 'spread' && wide, box);
    }
  }, [books, index, wide]);

  // the viewer has the incoming Book's pages in: the curl takes over from the cube's static face
  const onReady = useCallback(() => setSwitching((s) => (s?.settled ? null : s)), []);

  const book = books[index]!;
  const translated = book.texts.titleTranslation[content];
  const viewing = books[shown]!;
  const face = (i: number, box: Box, still?: boolean) => (
    <Face book={books[i]!} spread={books[i]!.layout === 'spread' && wide} box={box} still={still} />
  );
  // the route's Site language: a link to the other one would rebuild every Screen (LocaleProvider)
  const back = (
    <Link
      href={`/${routeLocale}${edit ? '/edit' : ''}`}
      className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'no-underline' })}
      aria-label={t('back')}
    >
      <span aria-hidden className="glyph">
        ‹
      </span>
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
      <main className="book-screen" data-edit={edit ? '' : undefined}>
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
            layout={viewing.layout}
            pages={viewing.pages}
            end={viewing.end}
            switching={!!switching}
            opens={opens}
            counterBook={switching ? { slug: book.slug, pages: book.pages.length, layout: book.layout } : undefined}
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
                    {face(switching.from, switching.box)}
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

/**
 * A static image of what the viewer shows of a Book, at its remembered Page (else the Cover), placed in `box` as the
 * curl places it: its root is the Board's outline. A cube face, or (`still`) the Book's still image under the curl.
 */
function Face({ book, spread, box, still }: { book: ScreenBook; spread: boolean; box: Box; still?: boolean }) {
  const { left, right, seeThrough } = openAt(remembered.get(book.slug) ?? 0, book.pages.length, spread);
  const { w, h, x, y, board, pageW } = fitPage(book.aspect, box, spread);
  // the Cover: as tall as the Board's outline, the whole image across from the spine (#198), never short of the Board (#295)
  const coverW = coverWidth(h, board, book.cover.w / book.cover.h, pageW);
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
      style={{ ...outline, '--end-board': colour } as CSSProperties}
    >
      <div className="cube-page" style={{ width: w, height: h, left: x - from, top: board }}>
        {spread && (left === null ? <div /> : seeThrough ? <SeeThrough>{page(left)}</SeeThrough> : page(left))}
        {right === 0 ? (
          // the Cover is the front Board, the object the Shelf shows
          <span className="face-cover" style={{ left: from - x, top: -board, width: coverW, height: outline.height }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={copyUrl(book, 0, spread, box)} alt="" style={{ backgroundImage: `url(${book.blurs[0]})` }} />
          </span>
        ) : (
          page(right)
        )}
      </div>
    </div>
  );
}
