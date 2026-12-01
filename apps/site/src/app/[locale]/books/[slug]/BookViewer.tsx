'use client';

import type { PageCurlHandle, PageSource } from '@books/page-curl/react';
import { Button, buttonVariants } from '@books/ui';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

// three.js stays out of the server bundle and out of every other chunk
const PageCurl = dynamic(() => import('@books/page-curl/react').then((m) => m.PageCurl), { ssr: false });

/** A Spread needs a landscape screen that is not a phone on its side (those are under 500 px tall). */
const WIDE = '(orientation: landscape) and (min-height: 500px)';
const REDUCE = '(prefers-reduced-motion: reduce)';

function useMedia(query: string) {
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
const remembered = new Map<string, number>();

type Props = {
  slug: string;
  /** `single`: always one Page (the per-Book override); `spread`: a Spread on wide screens, one Page on phones. */
  layout: 'single' | 'spread';
  /** Page images, Cover first, each as its web copies. */
  pages: PageSource[];
  /** The End card's `mailto:` link; without one the End card has no e-mail button. */
  contactHref?: string;
};

/** The Book with its ‹ › Turn buttons and "n / m" counter; arrow keys and PageUp/PageDown Turn too. */
export function BookViewer({ slug, layout, pages, contactHref }: Props) {
  const t = useTranslations('Book');
  const wide = useMedia(WIDE);
  const spread = layout === 'spread' && wide;
  const reduce = useMedia(REDUCE);
  const curl = useRef<PageCurlHandle>(null);
  const [pagesShown, setPagesShown] = useState(() => remembered.get(slug) ?? 0);
  const [ready, setReady] = useState(false);
  const sheets = spread ? Math.ceil(pages.length / 2) : pages.length;
  const turned = spread ? Math.ceil(pagesShown / 2) : pagesShown; // Sheets turned
  // reduced motion: the spring settles within a frame, so a Turn is an instant change
  const params = useMemo(() => (reduce ? { omega: 1000 } : undefined), [reduce]);

  const onPageChange = useCallback(
    (i: number) => {
      const n = spread ? Math.min(2 * i, pages.length) : i;
      remembered.set(slug, n);
      setPagesShown(n);
      setReady(true);
    },
    [spread, pages.length, slug],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as Element).closest?.('[popover], input, textarea')) return;
      // an open sheet or menu owns the keys, also before focus has moved into it
      if (document.querySelector('[role=dialog], [role=menu]')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') curl.current?.next();
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') curl.current?.prev();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const atEnd = turned >= sheets;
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
        end={
          // inert: out of the Tab order while it is under the Pages
          <div className="end-card" aria-hidden={!atEnd} inert={!atEnd}>
            <h2>{t('endTitle')}</h2>
            <p className="secondary">{t('endBody')}</p>
            {contactHref && (
              <a href={contactHref} className={buttonVariants({ className: 'mt-2 justify-self-center no-underline' })}>
                {t('contact')}
              </a>
            )}
          </div>
        }
      />
      <div className="book-turns">
        <Button variant="ghost" size="icon" aria-label={t('prev')} disabled={!ready || turned === 0} focusableWhenDisabled onClick={() => curl.current?.prev()}>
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
        <Button variant="ghost" size="icon" aria-label={t('next')} disabled={!ready || atEnd} focusableWhenDisabled onClick={() => curl.current?.next()}>
          <span aria-hidden className="glyph">›</span>
        </Button>
      </div>
    </div>
  );
}
