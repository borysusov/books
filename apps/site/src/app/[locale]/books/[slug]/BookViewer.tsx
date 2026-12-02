'use client';

import { EditableText, type SaveInput } from '@books/editor';
import { openAt, pagesShown as shownAt } from '@books/page-curl/frame';
import type { PageCurlHandle, PageSource, VerticalDrag } from '@books/page-curl/react';
import { Button, buttonVariants } from '@books/ui';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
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

/** On the home screen: a Book opened from the Shelf after its End card starts at the Cover; any other Page is kept. */
export function ForgetEndCards() {
  useEffect(() => {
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

type Props = {
  slug: string;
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
 * printed Book's back cover: the board in the Book's tone shows round an endpaper, but not at the spine (#73).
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
export function BookViewer({ slug, layout, pages, end, hidden, onReady, onVerticalDrag, children }: Props) {
  const t = useTranslations('Book');
  const wide = useMedia(WIDE);
  const spread = layout === 'spread' && wide;
  const reduce = useMedia(REDUCE);
  const curl = useRef<PageCurlHandle>(null);
  const [pagesShown, setPagesShown] = useState(() => remembered.get(slug) ?? 0);
  const [ready, setReady] = useState(false);
  const sheets = openAt(pages.length, pages.length, spread).turned; // turned at the End card: the Sheet count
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
      <PageCurl
        ref={curl}
        className="book-view"
        pages={pages}
        layout={spread ? 'spread' : 'single'}
        index={turned}
        params={params}
        onPageChange={onPageChange}
        onVerticalDrag={onVerticalDrag}
        style={hidden ? { visibility: 'hidden' } : undefined}
        end={<EndCard hidden={!atEnd} {...end} />}
      />
      {children}
      <div className="book-turns">
        <Button variant="ghost" size="icon" aria-label={t('prev')} disabled={hidden || !ready || turned === 0} focusableWhenDisabled onClick={() => curl.current?.prev()}>
          <span aria-hidden className="glyph">‹</span>
        </Button>
        <p className="book-counter secondary" aria-live="polite">
          {/* n / m counts what a Turn shows (a Page, or a Spread), the End card is not one of them */}
          {ready && atEnd && <span className="sr-only">{t('endTitle')}</span>}
          {ready && !atEnd && (
            <>
              <span aria-hidden>
                {turned + 1} / {sheets}
              </span>
              <span className="sr-only">{t(spread ? 'spread' : 'page', { n: turned + 1, m: sheets })}</span>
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
