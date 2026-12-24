'use client';

import { EditableText, type SaveInput } from '@books/editor';
import { localizeElement, type Book, type PageImage } from '@books/books';
import { coverWidth, fitPage, openAt, type Box } from '@books/page-curl/frame';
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
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { ownerLocale } from '../../../../i18n/routing';
import { CoverPicture, loadCurl, loadedCurl, Opening, REDUCE, useMedia, WIDE } from '../../../../opening/Opening';
import {
  hasPage,
  openingNumber,
  pageOf,
  registerViewer,
  rememberPage,
  shelfSeen,
  takeOpening,
} from '../../../../opening/position-memory';
import { loadLiterata, setEndCardsInLiterata, useEndCardFont } from '../../../../literata';
import { endCardColours } from './tone';

/**
 * True once the curl's code is in. Not `next/dynamic` or `lazy`: those suspend on their first render even when the
 * code is in, and React holds a Suspense reveal back ~300 ms, so the Cover sat still that long after the Opening
 * before it Turned (#209).
 */
function useCurlLoaded() {
  const [loaded, setLoaded] = useState(!!loadedCurl());
  useEffect(() => {
    if (!loaded) void loadCurl().then(() => setLoaded(true));
  }, [loaded]);
  return loaded;
}

/** The curl, rendered only once `useCurlLoaded` is true. */
function PageCurl(props: ComponentProps<typeof PageCurlType>) {
  const curl = loadedCurl();
  return curl ? createElement(curl.PageCurl, props) : null;
}

/**
 * The closed Book: the Cover, placed where the curl draws it, under the canvas. It is where the Opening lands and
 * what going back shrinks, and it stands in for the canvas until the Cover is drawn (the canvas is blank before, #68).
 */
function ClosedBook({
  slug,
  cover,
  spine,
  aspect,
  spread,
  hidden,
}: {
  slug: string;
  cover: PageImage;
  spine: End['spine'];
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
        <CoverPicture cover={cover} spine={spine} />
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
  /** Page images, Cover first, each as its web copies. */
  pages: PageSource[];
  end: End;
  /** Hides the Book (canvas and End card) while the Switch's cube stands in for it. */
  switching?: boolean;
  /**
   * While the cube stands in: the Pages shown and the page count of the Book the screen is on, as the Titles and dots
   * show it, for the counter: the viewer changes Book only once the cube settles (#220).
   */
  counterBook?: { shown: number; pages: number };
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

/** Keys (and wheel gestures) meant for the Book: not with a modifier (Shift too, on a key), not in a text field, and not while a sheet or menu is open. */
export const forBook = (e: KeyboardEvent | WheelEvent) =>
  !e.defaultPrevented &&
  !e.altKey &&
  !e.ctrlKey &&
  !e.metaKey &&
  !(e instanceof KeyboardEvent && e.shiftKey) && // Shift with an arrow extends a text selection (the End card's address)
  !(e.target as Element).closest?.('[popover], input, textarea, [contenteditable]') &&
  // an open sheet or menu owns the keys, also before focus has moved into it
  !document.querySelector('[role=dialog], [role=menu]');

/** What the End card shows of a Book. */
export type End = {
  /** The Book's tone (the Cover's main colour); without one, a neutral warm grey. */
  tone: string | undefined;
  /** The band along the Cover's spine: its colour and its width as a share of the Cover's; the Board takes it at the spine (#208). */
  spine?: { colour: string; width: number };
  /** The endpaper's leaves and dots, in the Cover's colours (#392). */
  endpaper?: Book['endpaper'];
  /** The Owners' End card note in every Site language: the card shows the Site language's (or its fallback). */
  notes: Partial<Record<SaveInput['locale'], string>>;
  /** The contact address and the printed Title for the e-mail's subject; without one the End card has no e-mail button, address or "Copy". */
  contact: { email: string; title: string } | undefined;
  /** On the edit Book screen: the note is edited in place, in the Site language. */
  edit?: boolean;
};

/** How long "Copy" reads "Copied", in ms. */
const COPIED_MS = 2000;

/**
 * The contact address as text, with "Copy": a `mailto:` link does nothing where the browser has no mail app to hand it
 * to, and the page cannot tell (#407). A refused clipboard selects the address instead, ready to be copied by hand.
 */
function ContactAddress({ email }: { email: string }) {
  const t = useTranslations('Book');
  const address = useRef<HTMLSpanElement>(null);
  // presses that copied, 0 once "Copied" has gone: a second press starts its time again
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email); // undefined without https, so inside the try
      setCopied((n) => n + 1);
    } catch {
      setCopied(0);
      if (address.current) getSelection()?.selectAllChildren(address.current);
    }
  };
  return (
    // data-selectable: a press on the row, beside the address too, is the browser's, not a Turn (the curl's viewer)
    <div className="end-address" data-selectable>
      <span ref={address} className="end-email">
        {email}
      </span>
      <Button
        variant="outline"
        className="border-current bg-transparent px-3 text-sm text-inherit"
        onClick={() => void copy()}
      >
        {/* both words keep their place, so the button keeps its width */}
        <span className="end-copy">
          <span className={copied ? 'invisible' : undefined}>{t('copy')}</span>
          <span className={copied ? undefined : 'invisible'}>{t('copied')}</span>
        </span>
      </Button>
      <span role="status" className="sr-only">
        {copied > 0 && t('copied')}
      </span>
    </div>
  );
}

/**
 * The End card, shown after the last Preview Page; `hidden` while it is under the Pages. It is the inside of the
 * printed Book's back cover: an endpaper patterned in the Cover's colours with the text on a paper label (#392), in the
 * Board the curl draws round every Page (#73, #154).
 * `still`: a picture of it in the Book's still image (BookStill), with no editable note.
 */
export function EndCard({
  hidden,
  still,
  tone,
  endpaper,
  notes,
  contact,
  edit,
}: End & { hidden?: boolean; still?: boolean }) {
  const t = useTranslations('Book');
  const content = ownerLocale(useLocale());
  const note = localizeElement(notes, content);
  const font = useEndCardFont();
  return (
    // inert: out of the Tab order while it is under the Pages
    <div
      className={`${still ? 'end-still' : 'end-card'} ${font}`}
      style={endCardColours(tone, endpaper) as CSSProperties}
      aria-hidden={hidden}
      inert={hidden}
    >
      <div className="end-paper">
        <div className="end-label">
          <h2>{t('endTitle')}</h2>
          <p>{t('endBody')}</p>
          {edit && !still ? (
            <EditableText as="p" field="endNote" locale={content} texts={notes} />
          ) : (
            note && <p lang={note.lang}>{note.text}</p>
          )}
          {contact && (
            <>
              <a
                href={`mailto:${contact.email}?subject=${encodeURIComponent(t('contactSubject', { title: contact.title }))}`}
                className={buttonVariants({ className: 'mt-1 font-semibold! no-underline' })}
              >
                {t('contact')}
              </a>
              <ContactAddress email={contact.email} />
            </>
          )}
        </div>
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
  pages,
  end,
  switching = false,
  counterBook,
  onReady,
  onVerticalDrag,
  children,
  face,
}: Props) {
  const t = useTranslations('Book');
  const wide = useMedia(WIDE);
  const spread = wide; // every Book is a Spread on wide screens, one Page on phones
  const reduce = useMedia(REDUCE);
  const curl = useRef<PageCurlHandle>(null);
  const [pagesShown, setPagesShown] = useState(() => pageOf(slug));
  const [ready, setReady] = useState(false);
  // a Sheet in flight: the still image under the canvas would show through where none lies yet (#195)
  const [turning, setTurning] = useState(false);
  const hidden = switching;
  const stillHidden = hidden || turning;
  const afterTransition = useAfterTransition();
  const started = useNextFrame();
  const curlLoaded = useCurlLoaded();
  // back to the Cover: the curl jumps there in place when its "open at" changes (#327)
  const [reset] = useState(() => () => setPagesShown(0));
  // in render, not an effect: a hidden Screen's effects are torn down, and it is a hidden one the Shelf must reach
  registerViewer(slug, reset);
  // Next shows a Screen it kept hidden as it was, but the Book may have moved since on another one (a Switch to it
  // from another Book's Screen): before paint, catch up with the remembered position
  const catchUp = useEffectEvent(() => {
    const n = pageOf(slug);
    if (n !== pagesShown) setPagesShown(n);
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the remembered position is outside React; before paint
  useLayoutEffect(() => catchUp(), []);
  const { turned, end: atEnd } = openAt(pagesShown, pages.length, spread);
  const counter = counterBook
    ? counterAt(counterBook.shown, counterBook.pages, wide)
    : counterAt(pagesShown, pages.length, spread);
  // after an Opening (always onto the Cover, #195), the Cover Turns once by itself (#161): the frame the Opening ends
  // (useAfterTransition), when the curl has its Pages in by then (it started during the Opening), else once it has
  const openCover = useRef(false);
  // the Pages shown the curl last reported; -1 before its Pages are in
  const shownIndex = useRef(-1);
  // the Opening this viewer acted on: a second run of the effect (Strict Mode), or the Screen shown again with no
  // Shelf between, does not Turn again
  const actedOn = useRef(0);
  const onShown = useEffectEvent(() => {
    // the first viewer after the Visitor left the Shelf; a Switch never Turns the Cover
    if (!takeOpening(reset) || actedOn.current === openingNumber()) return;
    actedOn.current = openingNumber();
    openCover.current = pagesShown === 0;
    if (openCover.current && shownIndex.current === 0) {
      openCover.current = false;
      curl.current?.next();
    }
  });
  useEffect(() => {
    if (afterTransition) onShown();
  }, [afterTransition]);
  // the End card's font: loaded while an open Book lies still, so after the Opening and its Cover Turn, and put on the
  // End card only while none shows; one the reader is on, or turning to, keeps the font it has (#392)
  const reading = ready && afterTransition && !hidden && !turning && pagesShown > 0 && !atEnd;
  useEffect(() => {
    if (!reading) return;
    let still = true;
    // a letter of each file the Site languages need: Latin, Polish, Cyrillic
    void loadLiterata('ałя', ['normal']).then((loaded) => loaded && still && setEndCardsInLiterata());
    return () => {
      still = false;
    };
  }, [reading]);
  // reduced motion: the spring settles within a frame, so a Turn is an instant change (the automatic one too)
  const params = useMemo(() => (reduce ? { omega: 1000 } : undefined), [reduce]);

  const onPageChange = useCallback(
    (n: number) => {
      rememberPage(slug, n);
      setPagesShown(n);
      setReady(true);
      onReady?.();
      shownIndex.current = n;
      if (openCover.current) {
        openCover.current = false;
        if (n === 0) curl.current?.next();
      }
    },
    [slug, onReady],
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
      {shelfSeen() && pagesShown === 0 ? (
        <ClosedBook slug={slug} cover={cover} spine={end.spine} aspect={aspect} spread={spread} hidden={stillHidden} />
      ) : (
        <BookStill slug={slug} face={face} hidden={stillHidden} />
      )}
      {/* from the frame after the Screen shows (useNextFrame), hidden while a View Transition runs (useAfterTransition) */}
      {started && curlLoaded && (
        <PageCurl
          ref={curl}
          className="book-view"
          pages={pages}
          layout={spread ? 'spread' : 'single'}
          openAt={pagesShown}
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
          {(ready || hasPage(slug) || counterBook) && (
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
