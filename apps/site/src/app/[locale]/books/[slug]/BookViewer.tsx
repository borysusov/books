'use client';

import { EditableText, type SaveInput } from '@books/editor';
import { localizeElement, type PageImage } from '@books/books';
import { coverWidth, fitPage, openAt, pagesShown as shownAt, type Box } from '@books/page-curl/frame';
import type { PageCurl as PageCurlType, PageCurlHandle, PageSource, VerticalDrag } from '@books/page-curl/react';
import { Button, buttonVariants } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import {
  createElement,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  ViewTransition,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';
import type { ImageVariant } from '@books/page-curl/pick';
import { ownerLocale } from '../../../../i18n/routing';
import { copyUrl } from './face';
import { endCardColours } from './tone';

// three.js stays in its own chunk, loaded only in the browser: the Shelf asks for it, so the Book screen has it ready
let curl: typeof import('@books/page-curl/react') | undefined;
const loadCurl = () => import('@books/page-curl/react').then((m) => (curl = m));

/**
 * True once the curl's code is in. Not `next/dynamic` or `lazy`: those suspend on their first render even when the
 * code is in, and React holds a Suspense reveal back ~300 ms, so the Cover sat still that long after the Opening
 * before it Turned (#209).
 */
function useCurlLoaded() {
  const [loaded, setLoaded] = useState(!!curl);
  useEffect(() => {
    if (!loaded) void loadCurl().then(() => setLoaded(true));
  }, [loaded]);
  return loaded;
}

/** The curl, rendered only once `useCurlLoaded` is true. */
function PageCurl(props: ComponentProps<typeof PageCurlType>) {
  return curl ? createElement(curl.PageCurl, props) : null;
}

/** A Spread needs a landscape screen that is not a phone on its side (those are under 500 px tall). */
export const WIDE = '(orientation: landscape) and (min-height: 500px)';
export const REDUCE = '(prefers-reduced-motion: reduce)';

export function useMedia(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const m = matchMedia(query);
      m.addEventListener('change', onChange);
      return () => m.removeEventListener('change', onChange);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

/**
 * Pages shown per Book (0 = the Cover, the page count = the End card), in memory for this tab: a Spread ↔ one-Page
 * change or a Switch back reopens the same Page; a fresh visit and the Shelf start at the Cover (docs/plan.md "Position memory").
 */
export const remembered = new Map<string, number>();
/**
 * Puts each Book's viewers back at the Cover. Next keeps a Book screen it left hidden, with its state, and shows it
 * again when the Visitor comes back: the Shelf resets every viewer while still hidden, so the Opening lands on the
 * Cover. Reset later, after it is shown, the closed Book would change under the running View
 * Transition, which skips it (#157). One entry per viewer ever mounted in the tab: a few dozen at most.
 */
const coverResets = new Map<string, Set<() => void>>();
/**
 * Puts each Book screen back on its own Book. A Switch moves a screen to another Book in place (`replaceState`), but
 * Next keeps that screen under its first URL: shown again by a tap on that first Book's Cover, it would show the
 * other Book (#209). Reset while hidden, like `coverResets`. One entry per Book screen ever mounted in the tab.
 */
export const screenResets = new Set<() => void>();
/** The Shelf has been on screen in this tab, so the browser has its Cover copies: the closed Book costs no download. */
let shelfSeen = false;
/**
 * The Visitor has just left the Shelf: the next Book screen came by an Opening, and its Cover Turns once by itself
 * (docs/plan.md "Opening", #161). The first viewer to start takes it, so a later Switch does not Turn.
 */
let leftShelf = false;

/** What the Shelf preloads of a Book: the Pages its Cover Turn shows (the Cover and first Page or Spread). */
export type Preload = { aspect: number; spread: boolean; pages: ImageVariant[][] };

/**
 * The Book screen's box for the Book, guessed on the Shelf from the window (globals.css `.book-screen`): on a phone
 * the Book has the screen less its side padding; elsewhere less the bar, the Title rows and the Turn row too.
 * ponytail: measured at 1280×800 and 390×844 (52 × 171 px, 8 × 0 px); a longer Title or a safe area changes it a
 * little, so a copy is missed only when the Book's size sits at a copy's edge. Measure the Book screen if that matters.
 */
const guessBox = (): Box =>
  matchMedia('(width < 40rem), (max-height: 499.98px)').matches
    ? { w: innerWidth - 8, h: innerHeight }
    : { w: innerWidth - 52, h: innerHeight - 171 };

/**
 * On the home screen: a Book opened from the Shelf always starts over, with the Opening and the Cover Turn (#195).
 * It also notes that the Shelf was seen (the Opening, #11), and preloads each Book's first Pages once the Shelf's
 * own images are in, as the copies the viewer will load, so the Cover Turns as the Opening lands on a slow
 * connection too (#241).
 */
export function ForgetPositions({ preload }: { preload: Preload[] }) {
  const go = useEffectEvent(() => {
    const wide = matchMedia(WIDE).matches;
    const box = guessBox();
    for (const b of preload) {
      for (const i of b.pages.keys()) {
        const img = new Image();
        img.fetchPriority = 'low';
        img.src = copyUrl(b, i, b.spread && wide, box);
      }
    }
  });
  useEffect(() => {
    const listener = () => go();
    if (document.readyState === 'complete') go();
    else addEventListener('load', listener, { once: true });
    return () => removeEventListener('load', listener);
  }, []);
  useEffect(() => {
    // the curl's code while the Shelf shows, so the Cover Turns right after the Opening, with no download (#209), and
    // its WebGL set-up, a long task that would otherwise land in the Opening or between it and the Turn (#239)
    void loadCurl().then((m) => m.warmUp());
    shelfSeen = true;
    leftShelf = false;
    for (const [slug, n] of remembered) if (n > 0) for (const reset of coverResets.get(slug) ?? []) reset();
    remembered.clear();
    for (const reset of screenResets) reset();
    // Next hides the home screen it leaves, which runs this cleanup
    return () => {
      leftShelf = true;
    };
  });
  return null;
}

// the Cover's thumbnails, then the viewer copies for a big Cover on a dense screen
const shelfCopies = (img: PageImage) => [...(img.thumbs ?? []), ...img.variants];
const srcSet = (img: PageImage, format: 'avif' | 'webp') =>
  shelfCopies(img)
    .map((v) => `${v[format]} ${v.w}w`)
    .join(', ');
// the width of `.shelf li` in globals.css: at most 60% of the window tall, ~75% of a phone's width, a third of a wider one
const sizes = (aspect: number) => {
  const tall = `${(60 * aspect).toFixed(2)}vh`;
  return `(max-width: 40rem) min(75vw, ${tall}), min(${tall}, (100vw - 5.5rem) / 3)`;
};

/**
 * A Book's Cover as the Shelf shows it. The closed Book on the Book screen uses the same `srcset` and `sizes`, so
 * the browser picks the copy the Shelf already has and the Opening does not wait for a download.
 */
export function CoverPicture({
  cover,
  fetchPriority,
}: {
  cover: PageImage;
  fetchPriority?: ComponentProps<'img'>['fetchPriority'];
}) {
  return (
    // the blur placeholder is drawn behind the image by `.cover-picture::before` (globals.css)
    <picture className="cover-picture" style={{ '--blur': `url(${cover.blurDataURL})` } as CSSProperties}>
      <source type="image/avif" srcSet={srcSet(cover, 'avif')} sizes={sizes(cover.w / cover.h)} />
      <img
        src={shelfCopies(cover)[0]!.webp}
        srcSet={srcSet(cover, 'webp')}
        sizes={sizes(cover.w / cover.h)}
        width={cover.w}
        height={cover.h}
        alt=""
        fetchPriority={fetchPriority}
      />
    </picture>
  );
}

/**
 * The Opening (#11): the Cover of Book `slug`, on the Shelf and as the closed Book, named for its Book, so a
 * navigation between the two grows it from one place into the other (View Transitions) and going back shrinks it.
 * Nothing else moves it (`default="none"`); under reduced motion it stays still and the Screens crossfade (ScreenFade).
 * Only the class changes with the media query: a different element type would remount the Shelf or the Book.
 */
export function Opening({ slug, children }: { slug: string; children: ReactNode }) {
  const reduce = useMedia(REDUCE);
  return (
    <ViewTransition name={`cover-${slug}`} share={reduce ? 'none' : 'auto'} default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * Around a whole Screen, above its DOM: under reduced motion a navigation to or from it crossfades (the Opening's
 * stand-in). React runs an enter or exit only for a `<ViewTransition>` with no element of the Screen above it.
 */
export function ScreenFade({ children }: { children: ReactNode }) {
  const fade = useMedia(REDUCE) ? 'auto' : 'none';
  return (
    <ViewTransition enter={fade} exit={fade} default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * The closed Book: the Cover, placed where the curl draws it, under the canvas. It is where the Opening lands and
 * what going back shrinks, and it stands in for the canvas until the Cover is drawn (the canvas is blank before, #68).
 */
function ClosedBook({
  slug,
  cover,
  aspect,
  spread,
  hidden,
}: {
  slug: string;
  cover: PageImage;
  aspect: number;
  spread: boolean;
  hidden: boolean;
}) {
  // whole px from the curl's own fit, set before the View Transition's snapshot and on every resize
  const place = useCallback(
    (box: HTMLDivElement) => {
      const picture = box.firstElementChild as HTMLElement;
      const fit = () => {
        const r = box.getBoundingClientRect();
        const { h, x, y, pageW, board } = fitPage(aspect, { w: r.width, h: r.height }, spread);
        // the right half of a Spread; the Cover is the front Board: as tall as the Board's outline, the whole image (#198), never short of the Board (#295)
        Object.assign(picture.style, {
          width: `${coverWidth(h, board, cover.w / cover.h, pageW)}px`,
          height: `${h + 2 * board}px`,
          left: `${x + (spread ? pageW : 0)}px`,
          top: `${y - board}px`,
        });
      };
      fit();
      const resize = new ResizeObserver(fit);
      resize.observe(box);
      return () => resize.disconnect();
    },
    [aspect, spread, cover],
  );
  return (
    <div ref={place} className="book-closed" aria-hidden style={hidden ? { visibility: 'hidden' } : undefined}>
      <Opening slug={slug}>
        <CoverPicture cover={cover} />
      </Opening>
    </div>
  );
}

/**
 * The Book at its open Page or End card, as a still image under the canvas (the Switch's `Face`): where the Opening
 * lands and what going back shrinks on any Page, and what shows until the curl has drawn, so a new curl (the Opening)
 * is never a blank Book (#157). The Book's box is measured before the View Transition's
 * snapshot.
 */
function BookStill({ slug, face, hidden }: { slug: string; face: (box: Box) => ReactNode; hidden: boolean }) {
  const [box, setBox] = useState<Box | null>(null);
  const measure = useCallback((el: HTMLDivElement) => {
    const fit = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      setBox((b) => (b?.w === w && b.h === h ? b : { w, h }));
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  return (
    <div ref={measure} className="book-still" aria-hidden inert style={hidden ? { visibility: 'hidden' } : undefined}>
      {box && <Opening slug={slug}>{face(box)}</Opening>}
    </div>
  );
}

type Props = {
  slug: string;
  /** The Cover as the Shelf shows it (the closed Book, #11). */
  cover: PageImage;
  /** A Page's width / height. */
  aspect: number;
  /** `single`: always one Page (the per-Book override); `spread`: a Spread on wide screens, one Page on phones. */
  layout: 'single' | 'spread';
  /** Page images, Cover first, each as its web copies. */
  pages: PageSource[];
  end: End;
  /** Hides the Book (canvas and End card) while the Switch's cube stands in for it. */
  switching?: boolean;
  /** A Switch from an open Book brought this one: on its Cover, the Cover Turns once the curl takes over from the cube (#238). */
  opens?: boolean;
  /**
   * While the cube stands in: the Book the screen is on, as the Titles and dots show it. The counter shows its
   * remembered position, not this viewer's: the viewer changes Book only once the cube settles (#220).
   */
  counterBook?: { slug: string; pages: number; layout: 'single' | 'spread' };
  /** Called whenever the viewer reports its Page, the first time once the Book's pages are in. */
  onReady?(): void;
  /** A vertical drag on the Book (the Switch); the axis locks at the drag threshold. */
  onVerticalDrag?(drag: VerticalDrag): void;
  /** Shown over the Book, in its place (the Switch's cube). */
  children?: ReactNode;
  /** The Book in `box` at its remembered position, as a still image (BookStill). */
  face(box: Box): ReactNode;
};

/** A View Transition (the Opening or its reverse) is running: by its pseudo-class, or its animations where that is missing. */
const transitioning = () => {
  try {
    if (document.documentElement.matches(':active-view-transition')) return true;
  } catch {} // an older Safari: the animations tell
  return document
    .getAnimations()
    .some((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'));
};

/**
 * True once no View Transition runs: the curl is hidden until the Opening is over, and the Cover Turns then (#161).
 * False again while Next keeps the Screen hidden, so a kept Screen shown again by an Opening waits too.
 */
function useAfterTransition() {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    let raf = 0;
    const check = () => (transitioning() ? (raf = requestAnimationFrame(check)) : setAfter(true));
    check();
    return () => {
      cancelAnimationFrame(raf);
      setAfter(false);
    };
  }, []);
  return after;
}

/**
 * True from the frame after the Screen is shown. The curl starts then, during the Opening, so it has its Pages in and
 * drawn when the Cover lands and Turns at once (#239); not in the commit that starts the Opening, whose long task its
 * set-up would lengthen into a stutter at the start of the grow (#157). Its WebGL set-up was made on the Shelf (warmUp).
 */
function useNextFrame() {
  const [next, setNext] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setNext(true));
    return () => {
      cancelAnimationFrame(raf);
      setNext(false);
    };
  }, []);
  return next;
}

/** Keys (and wheel gestures) meant for the Book: not with a modifier, not in a text field, and not while a sheet or menu is open. */
export const forBook = (e: KeyboardEvent | WheelEvent) =>
  !e.defaultPrevented &&
  !e.altKey &&
  !e.ctrlKey &&
  !e.metaKey &&
  !(e.target as Element).closest?.('[popover], input, textarea, [contenteditable]') &&
  // an open sheet or menu owns the keys, also before focus has moved into it
  !document.querySelector('[role=dialog], [role=menu]');

/** What the End card shows of a Book. */
export type End = {
  /** The Book's tone (the Cover's main colour); without one, a neutral warm grey. */
  tone: string | undefined;
  /** The band along the Cover's spine: its colour and its width as a share of the Cover's; the Board takes it at the spine (#208). */
  spine?: { colour: string; width: number };
  /** The Owners' End card note in every Site language: the card shows the Site language's (or its fallback). */
  notes: Partial<Record<SaveInput['locale'], string>>;
  /** The e-mail button's address and the printed Title for its subject; without one the End card has no e-mail button. */
  contact: { email: string; title: string } | undefined;
  /** On the edit Book screen: the note is edited in place, in the Site language. */
  edit?: boolean;
};

/**
 * The End card, shown after the last Preview Page; `hidden` while it is under the Pages. It is the inside of the
 * printed Book's back cover: an endpaper in the Book's tone, in the Board the curl draws round every Page (#73, #154).
 * `still`: a picture of it in the Book's still image (BookStill), with no editable note.
 */
export function EndCard({ hidden, still, tone, notes, contact, edit }: End & { hidden?: boolean; still?: boolean }) {
  const t = useTranslations('Book');
  const content = ownerLocale(useLocale());
  const note = localizeElement(notes, content);
  return (
    // inert: out of the Tab order while it is under the Pages
    <div
      className={still ? 'end-still' : 'end-card'}
      style={endCardColours(tone) as CSSProperties}
      aria-hidden={hidden}
      inert={hidden}
    >
      <div className="end-paper">
        <h2>{t('endTitle')}</h2>
        <p className="secondary">{t('endBody')}</p>
        {edit && !still ? (
          <EditableText as="p" field="endNote" locale={content} texts={notes} />
        ) : (
          note && (
            <p className="secondary" lang={note.lang}>
              {note.text}
            </p>
          )
        )}
        {contact && (
          <a
            href={`mailto:${contact.email}?subject=${encodeURIComponent(t('contactSubject', { title: contact.title }))}`}
            className={buttonVariants({ className: 'mt-2 justify-self-center no-underline' })}
          >
            {t('contact')}
          </a>
        )}
      </div>
    </div>
  );
}

/**
 * The counter's "n / m" for a Book of `pages` faces with `pagesShown` shown: its steps are every Sheet turned and the
 * Cover before them; the End card is the last (docs/plan.md "Counter").
 */
const counterAt = (pagesShown: number, pages: number, spread: boolean) => {
  const { turned, end } = openAt(pagesShown, pages, spread);
  return { n: turned + 1, m: openAt(pages, pages, spread).turned + 1, end, spread };
};

/** The Book with its ‹ › Turn buttons and "n / m" counter; arrow keys and PageUp/PageDown Turn too. */
export function BookViewer({
  slug,
  cover,
  aspect,
  layout,
  pages,
  end,
  switching = false,
  opens = false,
  counterBook,
  onReady,
  onVerticalDrag,
  children,
  face,
}: Props) {
  const t = useTranslations('Book');
  const wide = useMedia(WIDE);
  const spread = layout === 'spread' && wide;
  const reduce = useMedia(REDUCE);
  const curl = useRef<PageCurlHandle>(null);
  const [pagesShown, setPagesShown] = useState(() => remembered.get(slug) ?? 0);
  const [ready, setReady] = useState(false);
  // a Sheet in flight: the still image under the canvas would show through where none lies yet (#195)
  const [turning, setTurning] = useState(false);
  const hidden = switching;
  const stillHidden = hidden || turning;
  const afterTransition = useAfterTransition();
  const started = useNextFrame();
  const curlLoaded = useCurlLoaded();
  // a new curl, at the remembered position
  const [curlKey, setCurlKey] = useState(0);
  const [reset] = useState(() => () => {
    setPagesShown(0);
    setCurlKey((k) => k + 1);
  });
  // in render, not an effect: a hidden Screen's effects are torn down, and it is a hidden one the Shelf must reach
  if (!coverResets.get(slug)?.has(reset)) coverResets.set(slug, (coverResets.get(slug) ?? new Set()).add(reset));
  // Next shows a Screen it kept hidden as it was, but the Book may have moved since on another one (a Switch to it
  // from another Book's Screen): before paint, catch up with the remembered position
  const catchUp = useEffectEvent(() => {
    const n = remembered.get(slug) ?? 0;
    if (n === pagesShown) return;
    setPagesShown(n);
    setCurlKey((k) => k + 1);
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the remembered position is outside React; before paint
  useLayoutEffect(() => catchUp(), []);
  const { turned, end: atEnd } = openAt(pagesShown, pages.length, spread);
  const counter = counterBook
    ? counterAt(remembered.get(counterBook.slug) ?? 0, counterBook.pages, counterBook.layout === 'spread' && wide)
    : counterAt(pagesShown, pages.length, spread);
  // after an Opening (always onto the Cover, #195), the Cover Turns once by itself (#161): the frame the Opening ends
  // (useAfterTransition), when the curl has its Pages in by then (it started during the Opening), else once it has
  const openCover = useRef(false);
  // the Sheets turned the curl last reported; -1 before its Pages are in
  const shownIndex = useRef(-1);
  const takeOpening = useEffectEvent(() => {
    if (!leftShelf) return; // Strict Mode runs the effect twice: the second run keeps the first one's answer
    openCover.current = pagesShown === 0;
    leftShelf = false;
    if (openCover.current && shownIndex.current === 0) {
      openCover.current = false;
      curl.current?.next();
    }
  });
  useEffect(() => {
    if (afterTransition) takeOpening();
  }, [afterTransition]);
  // after a Switch from an open Book, the closed Book opens as it arrives (#238): once the curl shows it, not while a
  // Switch queued behind this one still hides it
  const arriving = useRef(opens);
  const arrive = useEffectEvent(() => {
    if (!arriving.current || !ready || hidden) return;
    arriving.current = false;
    if (pagesShown === 0) curl.current?.next();
  });
  useEffect(() => arrive(), [ready, hidden]);
  // reduced motion: the spring settles within a frame, so a Turn is an instant change (the automatic one too)
  const params = useMemo(() => (reduce ? { omega: 1000 } : undefined), [reduce]);

  const onPageChange = useCallback(
    (i: number) => {
      const n = shownAt(i, pages.length, spread);
      remembered.set(slug, n);
      setPagesShown(n);
      setReady(true);
      onReady?.();
      shownIndex.current = i;
      if (openCover.current) {
        openCover.current = false;
        if (i === 0) curl.current?.next();
      }
    },
    [spread, pages.length, slug, onReady],
  );

  // while the Switch's cube stands in for the Book, nothing Turns it; read when the key comes, so a key right after
  // the cube goes is not lost to a listener still waiting to be re-added
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (hidden || !forBook(e)) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') curl.current?.next();
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') curl.current?.prev();
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <div className="book-stage">
      {/* On the Cover after the Shelf, the Shelf's own Cover copy: the Opening waits for no download. Anywhere else
          (a direct visit loads no Cover copy but the curl's) the still image of the open Page. */}
      {shelfSeen && pagesShown === 0 ? (
        <ClosedBook slug={slug} cover={cover} aspect={aspect} spread={spread} hidden={stillHidden} />
      ) : (
        <BookStill slug={slug} face={face} hidden={stillHidden} />
      )}
      {/* from the frame after the Screen shows (useNextFrame), hidden while a View Transition runs (useAfterTransition) */}
      {started && curlLoaded && (
        <PageCurl
          key={curlKey}
          ref={curl}
          className="book-view"
          pages={pages}
          layout={spread ? 'spread' : 'single'}
          index={turned}
          params={params}
          onPageChange={onPageChange}
          onTurning={setTurning}
          onVerticalDrag={onVerticalDrag}
          aspect={aspect}
          coverAspect={cover.w / cover.h}
          board={endCardColours(end.tone)['--end-board']}
          spine={end.spine}
          style={hidden || !afterTransition ? { visibility: 'hidden' } : undefined}
          end={<EndCard hidden={!atEnd} {...end} />}
        />
      )}
      {children}
      <div className="book-turns">
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('prev')}
          disabled={hidden || !ready || turned === 0}
          focusableWhenDisabled
          onClick={() => curl.current?.prev()}
        >
          <span aria-hidden className="glyph">
            ‹
          </span>
        </Button>
        <p className="book-counter secondary" aria-live="polite">
          {/* from the first frame on a remembered position, under its still image (the Opening, #157) */}
          {(ready || remembered.has(slug) || counterBook) && (
            <>
              <span aria-hidden>
                {counter.n} / {counter.m}
              </span>
              {/* on the End card screen readers hear its title, not "Page 5 of 5" */}
              <span className="sr-only">
                {counter.end ? t('endTitle') : t(counter.spread ? 'spread' : 'page', { n: counter.n, m: counter.m })}
              </span>
            </>
          )}
        </p>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('next')}
          disabled={hidden || !ready || atEnd}
          focusableWhenDisabled
          onClick={() => curl.current?.next()}
        >
          <span aria-hidden className="glyph">
            ›
          </span>
        </Button>
      </div>
    </div>
  );
}
