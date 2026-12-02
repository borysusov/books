'use client';

import { EditableText, type SaveInput } from '@books/editor';
import type { PageImage } from '@books/books';
import { fitPage, openAt, pagesShown as shownAt } from '@books/page-curl/frame';
import type { PageCurlHandle, PageSource, VerticalDrag } from '@books/page-curl/react';
import { Button, buttonVariants } from '@books/ui';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, ViewTransition, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { endCardColours } from './tone';

// three.js stays out of the server bundle and out of every other chunk
const PageCurl = dynamic(() => import('@books/page-curl/react').then((m) => m.PageCurl), { ssr: false });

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
 * Pages shown per Book (0 = the Cover, the page count = the End card), in memory for this tab: a language switch or
 * a Spread ↔ one-Page change reopens the same Page; a fresh visit starts at the Cover (docs/plan.md "Position memory").
 */
export const remembered = new Map<string, number>();
/** The Books whose remembered position is the End card. */
const ended = new Set<string>();
/** How many times the Shelf has forgotten each Book's End card. */
const forgotten = new Map<string, number>();
/** The Shelf has been on screen in this tab, so the browser has its Cover copies: the closed Book costs no download. */
let shelfSeen = false;

/**
 * On the home screen: a Book opened from the Shelf after its End card starts at the Cover; any other Page is kept.
 * It also notes that the Shelf was seen (the Opening, #11).
 */
export function ForgetEndCards() {
  useEffect(() => {
    shelfSeen = true;
    for (const slug of ended) {
      remembered.delete(slug);
      forgotten.set(slug, (forgotten.get(slug) ?? 0) + 1);
    }
    ended.clear();
  });
  return null;
}

/**
 * Part of the viewer's key. Next keeps a Book screen it left hidden, with its state, and shows it again when the
 * Visitor comes back; a Book whose End card the Shelf has forgotten since gets a new viewer, at the Cover.
 */
export const useForgotten = (slug: string) =>
  useSyncExternalStore(
    () => () => {},
    () => forgotten.get(slug) ?? 0,
    () => 0,
  );

// the Cover's thumbnails, then the viewer copies for a big Cover on a dense screen
const shelfCopies = (img: PageImage) => [...(img.thumbs ?? []), ...img.variants];
const srcSet = (img: PageImage, format: 'avif' | 'webp') => shelfCopies(img).map((v) => `${v[format]} ${v.w}w`).join(', ');
// the width of `.shelf li` in globals.css: at most 60% of the window tall, ~75% of a phone's width, a third of a wider one
const sizes = (aspect: number) => {
  const tall = `${(60 * aspect).toFixed(2)}vh`;
  return `(max-width: 40rem) min(75vw, ${tall}), min(${tall}, (100vw - 5.5rem) / 3)`;
};

/**
 * A Book's Cover as the Shelf shows it. The closed Book on the Book screen uses the same `srcset` and `sizes`, so
 * the browser picks the copy the Shelf already has and the Opening does not wait for a download.
 */
export function CoverPicture({ cover, fetchPriority }: { cover: PageImage; fetchPriority?: ComponentProps<'img'>['fetchPriority'] }) {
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
function ClosedBook({ slug, cover, aspect, spread, hidden }: { slug: string; cover: PageImage; aspect: number; spread: boolean; hidden?: boolean }) {
  // whole px from the curl's own fit, set before the View Transition's snapshot and on every resize
  const place = useCallback(
    (box: HTMLDivElement) => {
      const picture = box.firstElementChild as HTMLElement;
      const fit = () => {
        const r = box.getBoundingClientRect();
        const { h, x, y, pageW, board } = fitPage(aspect, { w: r.width, h: r.height }, spread);
        // the right half of a Spread; the Cover is the front Board: it fills the Board's outline (the curl's "cover" fit)
        Object.assign(picture.style, { width: `${pageW + board}px`, height: `${h + 2 * board}px`, left: `${x + (spread ? pageW : 0)}px`, top: `${y - board}px` });
      };
      fit();
      const resize = new ResizeObserver(fit);
      resize.observe(box);
      return () => resize.disconnect();
    },
    [aspect, spread],
  );
  return (
    <div ref={place} className="book-closed" aria-hidden style={hidden ? { visibility: 'hidden' } : undefined}>
      <Opening slug={slug}>
        <CoverPicture cover={cover} />
      </Opening>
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
  hidden?: boolean;
  /** Called whenever the viewer reports its Page, the first time once the Book's pages are in. */
  onReady?(): void;
  /** A vertical drag on the Book (the Switch); the axis locks at the drag threshold. */
  onVerticalDrag?(drag: VerticalDrag): void;
  /** Shown over the Book, in its place (the Switch's cube). */
  children?: ReactNode;
  /** Shown in the Book's place until the curl has drawn, with the counter already showing (a language switch). */
  standIn?: ReactNode;
};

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
  /** The Owners' End card note; `lang` only when it is not in the Site language (a fallback). */
  note: { text: string; lang: string | undefined } | undefined;
  /** The `mailto:` link; without one the End card has no e-mail button. */
  contactHref: string | undefined;
  /** On the edit Book screen: the note in every Site language, edited in place in `locale`. */
  edit?: { texts: Partial<Record<SaveInput['locale'], string>>; locale: SaveInput['locale'] };
};

/**
 * The End card, shown after the last Preview Page; `hidden` while it is under the Pages. It is the inside of the
 * printed Book's back cover: an endpaper in the Book's tone, in the Board the curl draws round every Page (#73, #154).
 */
export function EndCard({ hidden, tone, note, contactHref, edit }: End & { hidden?: boolean }) {
  const t = useTranslations('Book');
  return (
    // inert: out of the Tab order while it is under the Pages
    <div className="end-card" style={endCardColours(tone) as CSSProperties} aria-hidden={hidden} inert={hidden}>
      <div className="end-paper">
        <h2>{t('endTitle')}</h2>
        <p className="secondary">{t('endBody')}</p>
        {edit ?
          <EditableText as="p" field="endNote" locale={edit.locale} texts={edit.texts} />
        : note && (
            <p className="secondary" lang={note.lang}>
              {note.text}
            </p>
          )
        }
        {contactHref && (
          <a href={contactHref} className={buttonVariants({ className: 'mt-2 justify-self-center no-underline' })}>
            {t('contact')}
          </a>
        )}
      </div>
    </div>
  );
}

/** The Book with its ‹ › Turn buttons and "n / m" counter; arrow keys and PageUp/PageDown Turn too. */
export function BookViewer({ slug, cover, aspect, layout, pages, end, hidden: switching, onReady, onVerticalDrag, children, standIn }: Props) {
  const t = useTranslations('Book');
  const wide = useMedia(WIDE);
  const spread = layout === 'spread' && wide;
  const reduce = useMedia(REDUCE);
  const curl = useRef<PageCurlHandle>(null);
  const [pagesShown, setPagesShown] = useState(() => remembered.get(slug) ?? 0);
  const [ready, setReady] = useState(false);
  const hidden = switching || !!standIn;
  // a new curl, at the remembered position
  const [curlKey, setCurlKey] = useState(0);
  // Next shows a Screen it kept hidden as it was, but the Book may have moved since on another one (the same Book in
  // another Site language): before paint, catch up with the remembered position
  const catchUp = useEffectEvent(() => {
    const n = remembered.get(slug) ?? 0;
    if (n === pagesShown) return;
    setPagesShown(n);
    setCurlKey((k) => k + 1);
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the remembered position is outside React; before paint
  useLayoutEffect(() => catchUp(), []);
  // the steps of the counter: every Sheet turned, and the Cover before them; the End card is the last (docs/plan.md "Counter")
  const steps = openAt(pages.length, pages.length, spread).turned + 1;
  const { turned, end: atEnd } = openAt(pagesShown, pages.length, spread);
  // reduced motion: the spring settles within a frame, so a Turn is an instant change
  const params = useMemo(() => (reduce ? { omega: 1000 } : undefined), [reduce]);

  const onPageChange = useCallback(
    (i: number) => {
      const n = shownAt(i, pages.length, spread);
      remembered.set(slug, n);
      if (n === pages.length) ended.add(slug);
      else ended.delete(slug);
      setPagesShown(n);
      setReady(true);
      onReady?.();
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
      {/* Only on the Cover: a Book that reopens on a remembered Page shows no Cover before the curl draws it. Only
          after the Shelf: a direct visit has no Opening, and loads no Cover copy but the curl's. */}
      {shelfSeen && pagesShown === 0 && <ClosedBook slug={slug} cover={cover} aspect={aspect} spread={spread} hidden={hidden} />}
      <PageCurl
        key={curlKey}
        ref={curl}
        className="book-view"
        pages={pages}
        layout={spread ? 'spread' : 'single'}
        index={turned}
        params={params}
        onPageChange={onPageChange}
        onVerticalDrag={onVerticalDrag}
        board={endCardColours(end.tone)['--end-board']}
        style={hidden ? { visibility: 'hidden' } : undefined}
        end={<EndCard hidden={!atEnd} {...end} />}
      />
      {children ?? standIn}
      <div className="book-turns">
        <Button variant="ghost" size="icon" aria-label={t('prev')} disabled={hidden || !ready || turned === 0} focusableWhenDisabled onClick={() => curl.current?.prev()}>
          <span aria-hidden className="glyph">‹</span>
        </Button>
        <p className="book-counter secondary" aria-live="polite">
          {(ready || !!standIn) && (
            <>
              <span aria-hidden>
                {turned + 1} / {steps}
              </span>
              {/* on the End card screen readers hear its title, not "Page 5 of 5" */}
              <span className="sr-only">{atEnd ? t('endTitle') : t(spread ? 'spread' : 'page', { n: turned + 1, m: steps })}</span>
            </>
          )}
        </p>
        <Button variant="ghost" size="icon" aria-label={t('next')} disabled={hidden || !ready || atEnd} focusableWhenDisabled onClick={() => curl.current?.next()}>
          <span aria-hidden className="glyph">›</span>
        </Button>
      </div>
    </div>
  );
}
