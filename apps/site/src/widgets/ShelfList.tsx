'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, type ComponentProps } from 'react';
import { loadCurl, PHONE, REDUCE } from '../opening/Opening';
import { bookGone, forgetPrepared, openBook, prepareBook, shelfShown } from '../opening/book-opens';
import { cameFrom } from '../opening/position-memory';
import { glass } from '../opening/safari-bars';
import { isPlainClick } from '../plain-click';
import { playEarlyTap, tapOnLift } from './shelf-early';
import { glide } from './shelf-glide';
import { openingPictures, type Preload } from './shelf-preload';

/** The curl's code (#209) and its WebGL set-up (#239), so neither lands in the Opening; again for each next viewer. */
const loadGraphics = () => loadCurl().then((m) => m.warmUp(glass().h));

/** The Book opens in a layer of its own (book-opens.ts), which changes the Screens itself. */
const opensInLayer = () => matchMedia(PHONE).matches && !matchMedia(REDUCE).matches;

/** Back from a Book: its Cover `li` is there again before the Book closes onto it, also further along the row. */
function returnToCover(list: HTMLElement, li: HTMLElement) {
  if (matchMedia(PHONE).matches) {
    // or Safari paints the Covers' placeholders first, as the Book closes
    for (const img of list.querySelectorAll('img')) img.decoding = 'sync';
  }
  if (list.scrollWidth > list.clientWidth)
    li.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'start' });
  void shelfShown(li.querySelector('a')!);
}

/**
 * The Shelf's list, labelled in the Site language. A tap opens its Book at once, whatever has loaded; `preload`: each
 * Book's first Pages, loaded ahead.
 */
export function ShelfList({
  preload,
  slugs,
  ...props
}: ComponentProps<'ul'> & { preload: Preload[]; slugs: string[] }) {
  const t = useTranslations('Home');
  const ul = useRef<HTMLUListElement>(null);

  const comeBack = useEffectEvent(() => {
    const from = cameFrom();
    const li = from && ul.current?.children[slugs.indexOf(from)];
    if (li) returnToCover(ul.current!, li as HTMLElement);
  });
  useLayoutEffect(() => comeBack(), []);

  /** What the Openings need, one after the other, never while a Book moves; a tap waits for none of it. */
  const loadAhead = useEffectEvent(async (stop: AbortSignal) => {
    // the Shelf itself first
    await Promise.all(Array.from(ul.current!.querySelectorAll('img'), (img) => img.decode())).then(
      () => (document.documentElement.dataset.covers = ''), // no placeholder is needed under them (home.css)
      () => {},
    );
    await Promise.allSettled(ul.current!.getAnimations({ subtree: true }).map((a) => a.finished)); // their entrance
    await bookGone();
    if (stop.aborted) return;
    void loadGraphics().catch(() => {});
    for (const [i, book] of preload.entries()) {
      await openingPictures(book).catch(() => {});
      await bookGone();
      if (stop.aborted) return;
      if (opensInLayer()) prepareBook(slugs[i]!, ul.current!.children[i]!.querySelector('a')!, book);
    }
  });
  useEffect(() => {
    let ahead = new AbortController();
    void loadAhead(ahead.signal);
    const stop = () => {
      ahead.abort();
      forgetPrepared();
    };
    const again = () => {
      stop();
      ahead = new AbortController();
      void loadAhead(ahead.signal);
    };
    addEventListener('resize', again); // what is prepared fits one size of the window
    return () => {
      stop();
      removeEventListener('resize', again);
    };
  }, []);

  const router = useRouter();
  const openOnPhone = useEffectEvent((e: MouseEvent) => {
    if (e.defaultPrevented || !isPlainClick(e)) return;
    if (!opensInLayer()) return;
    const li = e.target instanceof Element && e.target.closest('li');
    const href = e.target instanceof Element && e.target.closest('a')?.getAttribute('href');
    if (!li || !href || !href.includes('/books/') || href.includes('/edit/')) return;
    const i = Array.from(ul.current!.children).indexOf(li);
    e.preventDefault();
    e.stopPropagation();
    void openBook(slugs[i]!, li.querySelector('a')!, preload[i]!, () => router.push(href));
  });
  useEffect(() => {
    const list = ul.current!;
    const open = (e: MouseEvent) => openOnPhone(e);
    list.addEventListener('click', open, true); // before the link's own
    list.addEventListener('touchend', tapOnLift);
    const stopGlide = glide(list);
    playEarlyTap(list);
    return () => {
      list.removeEventListener('click', open, true);
      list.removeEventListener('touchend', tapOnLift);
      stopGlide();
    };
  }, []);

  return (
    <ul
      {...props}
      ref={ul}
      aria-label={t('shelf')}
      // the entrance: in the page's HTML only, so on a page load and not on the way back from a Book; its early script
      // takes it away (`rise`)
      data-rise={typeof window === 'undefined' ? '' : undefined}
      suppressHydrationWarning
    />
  );
}
