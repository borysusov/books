'use client';

import { EditableText, type SaveInput } from '@books/editor';
import { localizeElement, type PageImage } from '@books/books';
import { bookPlaces, openAt, type Box } from '@books/page-curl/frame';
import type { ImageVariant } from '@books/page-curl/pick';
import type {
  BackBand,
  PageCurl as PageCurlType,
  PageCurlHandle,
  PageSource,
  VerticalDrag,
} from '@books/page-curl/react';
import { Button, CheckIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import {
  createElement,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { ownerLocale } from '../../../../i18n/routing';
import { bookMoving } from '../../../../opening/book-opens';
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
import { rememberPulled } from '../../../../opening/pulled';
import { PullHint } from './PullHint';
import type { ScreenBook } from './BookScreen';
import { PageTexts, type PageText } from './PageTexts';
import type { Wish } from './wish';
import { boxOf, roomOf } from '../../../../opening/face';
import { Picture } from '../../../../opening/Picture';
import {
  loadEndCardFont,
  loadPastedown,
  showEndCardFont,
  useEndCardFont,
  usePastedown,
  type Pastedown,
} from '../../../../end-card';
import { boardColours } from './tone';

/**
 * True once the curl's code is in. Not `next/dynamic` or `lazy`: those suspend on their first render even when the
 * code is in, and React holds a Suspense reveal back ~300 ms, so the Cover sat still that long after the Opening
 * before it Turned (#209).
 */
export function useCurlLoaded() {
  const [loaded, setLoaded] = useState(!!loadedCurl());
  useEffect(() => {
    if (!loaded) void loadCurl().then(() => setLoaded(true));
  }, [loaded]);
  return loaded;
}

/** The curl, rendered only once `useCurlLoaded` is true. */
export function PageCurl(props: ComponentProps<typeof PageCurlType>) {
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
        const { front } = bookPlaces({ aspect, coverAspect: cover.w / cover.h }, boxOf(box), spread);
        const { x, y, w, h } = front.large;
        // the right half of a Spread; the Cover is the front Board: as tall as the Board's outline, the whole image (#198), never short of the Board (#295)
        Object.assign(picture.style, {
          width: `${w}px`,
          height: `${h}px`,
          left: `${x}px`,
          top: `${y}px`,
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

/** How long a Book page waits for the still image's pictures before it goes on without them, ms. */
const PICTURE_CAP = 1000;
/** This document came by a refresh. */
const refreshed = () =>
  (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload';

/**
 * The Book at its open Page or End card, as a still image under the canvas (the Switch's `Face`): where the Opening
 * lands and what going back shrinks on any Page, and what shows until the curl has drawn, so a new curl (the Opening)
 * is never a blank Book (#157). The Book's box is measured before the View Transition's
 * snapshot.
 */
function BookStill({
  slug,
  face,
  hidden,
  painted,
  onPainted,
}: {
  slug: string;
  face: (box: Box) => ReactNode;
  hidden: boolean;
  /** `onPainted` has run in this viewer. */
  painted: boolean;
  /** Its pictures are in, or have taken too long. */
  onPainted(): void;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const still = useRef<HTMLDivElement>(null);
  // a refresh: the Visitor has just seen this Book sharp, and the browser has its pictures. Their blur placeholders
  // would only flash before them. By `box`, so not in the render that hydrates
  const quiet = !!box && !painted && refreshed();
  const tell = useEffectEvent(onPainted);
  useEffect(() => {
    if (!box) return;
    let on = true;
    const imgs = [...still.current!.querySelectorAll('img')].map((img) => img.decode().catch(() => {}));
    void Promise.race([Promise.all(imgs), new Promise((done) => setTimeout(done, PICTURE_CAP))]).then(
      () => on && tell(),
    );
    return () => {
      on = false;
    };
  }, [box]);
  const measure = useCallback((el: HTMLDivElement) => {
    const fit = () => {
      const box = boxOf(el);
      setBox((b) => (JSON.stringify(b) === JSON.stringify(box) ? b : box));
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  return (
    <div
      ref={measure}
      className="book-still"
      aria-hidden
      inert
      style={hidden || quiet ? { visibility: 'hidden' } : undefined}
    >
      <div ref={still} className="contents">
        {box && <Opening slug={slug}>{face(box)}</Opening>}
      </div>
    </div>
  );
}

/** The controls a large closed Book may cover, by their names in `data-large` (globals.css). */
const COVERED = {
  bar: '.book-bar > *',
  titles: '.book-titles',
  turns: '.book-turns',
  dots: '.book-dots',
};

/** Which controls the closed Book that `place` gives covers, or comes closer to than 4 px. */
function covered(stage: HTMLElement, place: (box: Box) => { x: number; y: number; w: number; h: number }): string {
  const screen = stage.closest('.book-screen');
  const el = stage.querySelector('.book-still, .book-closed');
  if (!screen || !el || !roomOf(el)) return '';
  const from = el.getBoundingClientRect();
  const { x, y, w, h } = place(boxOf(el));
  const [left, top] = [from.left + x - 4, from.top + y - 4];
  return Object.entries(COVERED)
    .filter(([, selector]) =>
      [...screen.querySelectorAll(selector)].some((control) => {
        const r = control.getBoundingClientRect();
        return r.left < left + w + 8 && r.right > left && r.top < top + h + 8 && r.bottom > top;
      }),
    )
    .map(([name]) => name)
    .join(' ');
}

type Props = {
  slug: string;
  /** The Cover as the Shelf shows it (the closed Book, #11). */
  cover: PageImage;
  /** A Page's width / height. */
  aspect: number;
  /** Page images, Cover first, each as its web copies. */
  pages: PageSource[];
  /** The blur placeholder of each Page: it stands in for a picture that is not in (#450). */
  blurs: string[];
  /** The Back cover, its web copies, blur placeholder and shape: the Book closes on it after the End card (#425). */
  back?: { copies: ImageVariant[]; blur: string; aspect: number; band?: BackBand };
  /** The Page on the last Sheet's back, in a Spread: the endpaper's left half (#459). */
  lastBack?: number;
  end: End;
  /** Each picture's text for a screen reader, by `openAt`'s numbers (`ScreenBook.pageTexts`), and its words' language. */
  pageTexts: (PageText | undefined)[];
  language: ScreenBook['language'];
  /** Hides the Book (canvas and End card) while the Switch's cube stands in for it. */
  switching?: boolean;
  /**
   * The controls that stay faded under a closed Book while the cube stands in: a viewer that comes up meanwhile has them so
   * from its first drawing, or they would show and fade away again.
   */
  covered?: string;
  /**
   * While the cube stands in: the Pages shown and the page count of the Book the screen is on, as the Titles and dots
   * show it, for the counter: the viewer changes Book only once the cube settles (#220).
   */
  counterBook?: { shown: number; pages: number; hasBack: boolean };
  /** Called whenever the viewer reports its Page, the first time once the Book's pages are in. */
  onReady?(): void;
  /** A vertical drag on the Book (the Switch); the axis locks at the drag threshold. */
  onVerticalDrag?(drag: VerticalDrag): void;
  /** The Turn asked for before this viewer was up: it makes it. */
  wish: Wish;
  /** A Sheet starts to move. */
  onTurn(): void;
  /** The Book in `box` at its remembered position, as a still image (BookStill). */
  face(box: Box): ReactNode;
};

/** A View Transition (the Opening or its reverse) is running: by its pseudo-class, or its animations where that is missing. */
const transitioning = () => {
  if (bookMoving()) return true;
  try {
    return document.documentElement.matches(':active-view-transition'); // Chrome lists its finished animations on and on
  } catch {} // an older Safari: the animations tell
  return document
    .getAnimations()
    .some((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'));
};

/**
 * True once no View Transition runs: the curl is hidden until the Opening is over, and the Cover Turns then (#161).
 * False again while Next keeps the Screen hidden, so a kept Screen shown again by an Opening waits too.
 */
export function useAfterTransition() {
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
export function useNextFrame() {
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
  !(e instanceof KeyboardEvent && e.shiftKey) && // Shift with an arrow extends a text selection (the End card's text)
  !(e.target as Element).closest?.('[popover], input, textarea, [contenteditable]') &&
  // an open sheet or menu owns the keys, also before focus has moved into it
  !document.querySelector('[role=dialog], [role=menu]');

/**
 * The viewer's params under reduced motion: the spring settles within a frame, so a Turn is an instant change (the automatic
 * one too), the Book is large or not, with no zoom between, under a finger too (#426), and no corner lifts (#477, #478).
 */
export const REDUCED = { omega: 1000, jumpZoom: true, lifts: false };

/**
 * The pull hint's words by the open Book's lower right corner: under the Book, where they are clear of the window's edge
 * and every control, else low on the Page, beside the corner that lifts (docs/plan.md "Pull hint").
 */
function placeHint(words: HTMLElement, aspect: number, spread: boolean) {
  const box = words.parentElement!;
  const from = box.getBoundingClientRect();
  const { x, y, w, h, board, pageW } = bookPlaces({ aspect }, boxOf(box), spread).fit;
  words.style.maxWidth = '';
  const [width, height] = [words.offsetWidth, words.offsetHeight];
  const under = { left: Math.max(4 - from.left, x + w + board - width), top: y + h + board + 8 };
  const [left, top] = [from.left + under.left, from.top + under.top];
  const taken = [...(box.closest('.book-screen')?.querySelectorAll('a, button, .book-counter') ?? [])].some((el) => {
    const r = el.getBoundingClientRect();
    return r.left < left + width + 4 && r.right > left - 4 && r.top < top + height && r.bottom > top;
  });
  const room = top + height + 4 <= innerHeight && !taken;
  const onPage = () => {
    // long words take two lines there
    words.style.maxWidth = `${0.72 * pageW - 16}px`;
    return { left: x + w - 0.28 * pageW - words.offsetWidth, top: y + h - words.offsetHeight - 16 };
  };
  const at = room ? under : onPage();
  Object.assign(words.style, { left: `${Math.round(at.left)}px`, top: `${Math.round(at.top)}px` });
}

/** What the End card shows of a Book. */
export type End = {
  /** The Book's tone (the Cover's main colour); without one, a neutral warm grey. */
  tone: string | undefined;
  /** The Back cover's main colour, the Board's right of the spine (#468); without one it is the tone. */
  backTone: string | undefined;
  /** The band along the Cover's spine: its colour and its width as a share of the Cover's; the Board takes it at the spine (#208). */
  spine?: { colour: string; width: number };
  /** The printed Book's last inside page, the card's background (#424). */
  pastedown?: Pastedown;
  /** The Owners' End card note in every Site language: the card shows the Site language's (or its fallback). */
  notes: Partial<Record<SaveInput['locale'], string>>;
  /** The contact address and the printed Title for the e-mail's subject. */
  contact: { email: string; title: string };
  /** On the edit Book screen: the note is edited in place, in the Site language. */
  edit?: boolean;
};

/** How long the End card says the address is copied, in ms. */
const COPIED_MS = 2000;

/**
 * The End card's contact row (#458): the address, a link that writes an e-mail, and an icon that copies it, as a
 * `mailto:` link does nothing where the browser has no mail app to hand it to, and the page cannot tell (#407).
 * A refused clipboard selects the address instead, ready to be copied by hand.
 */
function Contact({ email, title }: { email: string; title: string }) {
  const t = useTranslations('Book');
  const address = useRef<HTMLSpanElement>(null);
  // presses that copied, 0 once "Address copied" has gone: a second press starts its time again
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
    <>
      <div className="end-contact">
        <a
          draggable={false} // a drag on it is no link to drop somewhere
          href={`mailto:${email}?subject=${encodeURIComponent(t('contactSubject', { title }))}`}
          className="end-write"
        >
          <span className="end-invite">{t('contact')}</span> {/* both lines keep their place, so nothing moves */}
          <span className="end-line">
            <span ref={address} className={`end-email ${copied ? 'invisible' : ''}`}>
              {email}
            </span>
            <span aria-hidden className={copied ? undefined : 'invisible'}>
              {t('copied')}
            </span>
          </span>
        </a>
        <Button variant="plain" className="end-copy min-h-0 p-0" aria-label={t('copy')} onClick={() => void copy()}>
          {copied ? (
            <CheckIcon aria-hidden className="size-(--icon)" />
          ) : (
            <CopyIcon aria-hidden className="size-(--icon)" />
          )}
        </Button>
      </div>
      <span role="status" className="sr-only">
        {copied > 0 && t('copied')}
      </span>
    </>
  );
}

/**
 * The End card, shown after the last Preview Page; `hidden` while it is under the Pages, or closed under the Back cover. It is the inside of the
 * printed Book's back cover: the Print PDF's own Pastedown, with the text on a plain white card (#458), in
 * the Board the curl draws round every Page (#73, #154).
 * `drawn`: false while the Book opens, over it.
 * `background`: in place of the Pastedown filling the card (a phone's, PhoneBook.tsx).
 * `still`: a picture of it in the Book's still image (BookStill), with no editable note.
 */
export function EndCard({
  hidden,
  drawn = true,
  still,
  background,
  tone,
  backTone,
  pastedown,
  notes,
  contact,
  edit,
}: End & { hidden?: boolean; drawn?: boolean; still?: boolean; background?: ReactNode }) {
  const t = useTranslations('Book');
  const content = ownerLocale(useLocale());
  const note = localizeElement(notes, content);
  const font = useEndCardFont();
  const image = usePastedown(pastedown);
  const text = useRef<HTMLDivElement>(null);
  // CSS cannot ask whether a box has more in it than shows: on a phone a finger may pan only that one (globals.css)
  useEffect(() => {
    const box = text.current!;
    const resize = new ResizeObserver(() => box.toggleAttribute('data-overflows', box.scrollHeight > box.clientHeight));
    resize.observe(box);
    for (const line of box.children) resize.observe(line); // a box as tall as it may be keeps its size as they grow
    return () => resize.disconnect();
  }, []);
  return (
    // inert: out of the Tab order while it is under the Pages, and once the Book closes on it
    <div
      className={`${still ? 'end-still' : 'end-card'} ${font}`}
      style={
        {
          '--end-board': boardColours({ tone, backTone }).right,
          visibility: drawn ? undefined : 'hidden',
        } as CSSProperties
      }
      aria-hidden={hidden}
      inert={hidden}
    >
      <div
        className="end-page"
        style={pastedown && !background ? { backgroundImage: `url(${pastedown.blur})` } : undefined}
      >
        {background}
        {!background && image && <Picture source={image} className="end-pastedown" />}
        <div ref={text} className="end-text" data-scrolls>
          <h2>{t('endTitle')}</h2>
          <p>{t('endBody')}</p>
          {edit && !still ? (
            <EditableText as="p" field="endNote" locale={content} texts={notes} />
          ) : (
            note && <p lang={note.lang}>{note.text}</p>
          )}
          <Contact {...contact} />
        </div>
      </div>
    </div>
  );
}

/**
 * The counter's "n / m" for a Book of `pages` faces with `pagesShown` shown: its steps are every Sheet turned and the
 * Cover before them; the End card is the last, or the Back cover after it (docs/plan.md "Counter").
 */
const counterAt = (pagesShown: number, pages: number, spread: boolean, hasBack: boolean) => {
  const { turned, end, back } = openAt(pagesShown, pages, spread, hasBack);
  return { n: turned + 1, m: openAt(pages + 1, pages, spread, hasBack).turned + 1, end, back, spread };
};

/** The Book with its ‹ › Turn buttons and "n / m" counter; arrow keys and PageUp/PageDown Turn too. */
export function BookViewer({
  slug,
  cover,
  aspect,
  pages,
  blurs,
  back,
  lastBack,
  end,
  pageTexts,
  language,
  switching = false,
  covered: coveredFrom,
  counterBook,
  onReady,
  onVerticalDrag,
  wish,
  onTurn,
  face,
}: Props) {
  const t = useTranslations('Book');
  const wide = useMedia(WIDE);
  const spread = wide; // every Book is a Spread on wide screens, one Page on phones
  const reduce = useMedia(REDUCE);
  const curl = useRef<PageCurlHandle>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [pagesShown, setPagesShown] = useState(() => pageOf(slug));
  const [ready, setReady] = useState(false);
  // a Sheet in flight: the still image under the canvas would show through where none lies yet (#195)
  const [turning, setTurning] = useState(false);
  const hidden = switching;
  const [marked] = useState(coveredFrom); // the first drawing's only: the mark is written on the element from then on
  const stillHidden = hidden || turning;
  const afterTransition = useAfterTransition();
  const started = useNextFrame();
  const curlLoaded = useCurlLoaded();
  // on a page load the still image is painted sharp before the curl's set-up, a long task the picture would wait for
  const [painted, setPainted] = useState(() => switching || shelfSeen());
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
  const open = openAt(pagesShown, pages.length, spread, !!back);
  const { end: atEnd, back: atBack } = open;
  const counter = counterBook
    ? counterAt(counterBook.shown, counterBook.pages, wide, counterBook.hasBack)
    : counterAt(pagesShown, pages.length, spread, !!back);
  // a closed Book is large (#426), but not while the cube stands in: the controls it covers fade, or stand on it
  const shut = !switching && (pagesShown === 0 || pagesShown > pages.length);
  const coverAspect = cover.w / cover.h;
  const backAspect = back?.aspect;
  const board = boardColours(end);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!shut || !el) return;
    const mark = () => {
      const places = (box: Box) => bookPlaces({ aspect, coverAspect, backAspect }, box, spread);
      el.dataset.large = covered(el, (box) => places(box)[pagesShown === 0 ? 'front' : 'back'].large);
    };
    mark();
    window.addEventListener('resize', mark);
    return () => {
      window.removeEventListener('resize', mark);
      delete el.dataset.large;
    };
  }, [shut, pagesShown, aspect, coverAspect, backAspect, spread]);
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
  const lying = ready && afterTransition && !hidden && !turning && pagesShown > 0;
  const reading = lying && !atEnd;
  useEffect(() => {
    if (!reading) return;
    let still = true;
    void loadEndCardFont().then((loaded) => loaded && still && showEndCardFont());
    return () => {
      still = false;
    };
  }, [reading]);
  // the card and its Pastedown (#424), drawn unseen under the Pages before a Turn can show them: once the Book first lies
  // still (in the Opening a new browser would stop for the first drawing of the card's shadows), or for a
  // reader who Turns on and on, from the second Turn. Never in sight and moving: a blurred card would turn sharp in the
  // middle of its Turn. The curl makes no Turn that shows the card until it is `endReady` (#425)
  const { pastedown } = end;
  const readOn = ready && pagesShown > 2 && pagesShown <= pages.length && !atEnd;
  const unseen = lying || readOn;
  const [drawn, setDrawn] = useState(false);
  if (!drawn && (unseen || atEnd)) setDrawn(true);
  const [settled, setSettled] = useState<Pastedown>();
  useEffect(() => {
    if (!unseen || !pastedown) return;
    let may = true;
    void loadPastedown(pastedown, () => may).then(() => may && setSettled(pastedown)); // also when it failed
    return () => {
      may = false;
    };
  }, [unseen, pastedown]);
  const endReady = drawn && settled === pastedown;
  const params = reduce ? REDUCED : undefined;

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

  useEffect(() => {
    if (hidden || !ready) return;
    let raf = 0;
    const act = () => {
      cancelAnimationFrame(raf);
      // two frames on, the canvas has taken over from the cube's face
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          const dir = wish.take();
          if (dir > 0) curl.current?.next();
          else if (dir < 0) curl.current?.prev();
        });
      });
    };
    wish.onAsk(act);
    if (wish.waits()) act();
    return () => {
      cancelAnimationFrame(raf);
      wish.onAsk(null);
    };
  }, [hidden, ready, wish]);
  const turn = (dir: 1 | -1) => {
    if (hidden) wish.ask(dir);
    else if (dir > 0) curl.current?.next();
    else curl.current?.prev();
  };
  const onTurning = useCallback(
    (on: boolean) => {
      setTurning(on);
      if (on) onTurn();
    },
    [onTurn],
  );

  // while the Switch's cube stands in for the Book, a Turn waits for it; read when the key comes, so a key right after
  // the cube goes is not lost to a listener still waiting to be re-added
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!forBook(e)) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <div ref={stage} className="book-stage" data-large={marked}>
      {/* On the Cover after the Shelf, the Shelf's own Cover copy: the Opening waits for no download. Anywhere else
          (a direct visit loads no Cover copy but the curl's) the still image of the open Page. */}
      {shelfSeen() && pagesShown === 0 ? (
        <ClosedBook slug={slug} cover={cover} spine={end.spine} aspect={aspect} spread={spread} hidden={stillHidden} />
      ) : (
        <BookStill slug={slug} face={face} hidden={stillHidden} painted={painted} onPainted={() => setPainted(true)} />
      )}
      {/* from the frame after the Screen shows (useNextFrame), hidden while a View Transition runs (useAfterTransition) */}
      {started && curlLoaded && painted && (
        <PageCurl
          ref={curl}
          className="book-view"
          pages={pages}
          back={back?.copies}
          blurs={back ? [...blurs, back.blur] : blurs}
          lastBack={lastBack}
          backAspect={backAspect}
          backBand={back?.band}
          layout={spread ? 'spread' : 'single'}
          openAt={pagesShown}
          params={params}
          onPageChange={onPageChange}
          onTurning={onTurning}
          onVerticalDrag={onVerticalDrag}
          onPull={rememberPulled}
          aspect={aspect}
          coverAspect={coverAspect}
          room={roomOf}
          board={board.left}
          boardRight={board.right}
          spine={end.spine}
          paused={hidden || !afterTransition}
          style={hidden || !afterTransition ? { visibility: 'hidden' } : undefined}
          endReady={endReady}
          end={<EndCard hidden={!atEnd} drawn={drawn} {...end} />}
        />
      )}
      {!end.edit && (
        <PullHint
          lying={reading && !atBack}
          turning={turning}
          here={afterTransition}
          switching={switching}
          reduce={reduce}
          curl={curl}
          className="book-hint"
          place={(words) => placeHint(words, aspect, spread)}
        />
      )}
      <div className="book-turns">
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('prev')}
          disabled={(!hidden && !ready) || counter.n === 1}
          focusableWhenDisabled
          onClick={() => turn(-1)}
        >
          <ChevronLeftIcon aria-hidden className="size-6" />
        </Button>
        <p className="book-counter secondary" aria-live="polite">
          {/* from the first frame on a remembered position, under its still image (the Opening, #157) */}
          {(ready || hasPage(slug) || counterBook) && (
            <>
              <span aria-hidden>
                {counter.n} / {counter.m}
              </span>
              {/* on the End card screen readers hear its title, on the Back cover its name, not "Page 5 of 5" */}
              <span className="sr-only">
                {counter.back
                  ? t('backCover')
                  : counter.end
                    ? t('endTitle')
                    : t(counter.spread ? 'spread' : 'page', { n: counter.n, m: counter.m })}
              </span>
            </>
          )}
        </p>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('next')}
          disabled={(!hidden && !ready) || counter.n === counter.m}
          focusableWhenDisabled
          onClick={() => turn(1)}
        >
          <ChevronRightIcon aria-hidden className="size-6" />
        </Button>
      </div>
      {/* none while the cube turns: the viewer still has the Book it leaves */}
      {!switching && <PageTexts texts={pageTexts} open={open} lastBack={lastBack} language={language} />}
    </div>
  );
}
