'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { loadCurl, PHONE, REDUCE } from '../opening/Opening';
import { openBook, shelfShown } from '../opening/book-opens';
import { coverFor } from '../opening/picture-store';
import { cameFrom } from '../opening/position-memory';
import { glass } from '../opening/safari-bars';
import { isPlainClick } from '../plain-click';
import { playEarlyTap, tapOnLift } from './shelf-early';
import { glide } from './shelf-glide';
import { openingPictures, riseOver, type Preload } from './shelf-preload';

let risen = false; // the entrance runs once per page load

/** The curl's code (#209) and its WebGL set-up (#239), so neither lands in the Opening; again for each next viewer. */
const loadGraphics = () => loadCurl().then((m) => m.warmUp(undefined, glass().h));

/** Back from a Book: its Cover `li` is there again before the Book closes onto it, also further along the row. */
function returnToCover(list: HTMLElement, li: HTMLElement) {
  if (matchMedia(PHONE).matches) {
    // or Safari paints the Covers' placeholders first, as the Book closes
    for (const img of list.querySelectorAll('img')) img.decoding = 'sync';
  }
  // the Book screen on a phone has loaded this very Cover (`shelfCover`); on a wider one there is none
  const img = li.querySelector('img')!;
  coverFor(img, li.querySelector('source')!.srcset);
  if (list.scrollWidth > list.clientWidth)
    li.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'start' });
  shelfShown(li.querySelector('a')!);
}

/**
 * The Shelf's list, labelled in the Site language: `data-rise` gives the Covers their entrance on the first load only
 * (globals.css). A tap opens its Book at once, whatever has loaded; `preload`: each Book's first Pages, loaded ahead.
 */
export function ShelfList({
  preload,
  slugs,
  ...props
}: ComponentProps<'ul'> & { preload: Preload[]; slugs: string[] }) {
  const t = useTranslations('Home');
  const [rise, setRise] = useState(!risen && !cameFrom()); // a Book closes onto Covers that lie still
  const ul = useRef<HTMLUListElement>(null);

  const comeBack = useEffectEvent(() => {
    const from = cameFrom();
    const li = from && ul.current?.children[slugs.indexOf(from)];
    if (li) returnToCover(ul.current!, li as HTMLElement);
  });
  useLayoutEffect(() => comeBack(), []);

  /** What the Book screens need, one after the other; a tap waits for none of it. */
  const loadAhead = useEffectEvent(async (left: () => boolean) => {
    if (!left()) void loadGraphics().catch(() => {});
    for (const book of preload) {
      if (left()) return;
      await openingPictures(book).catch(() => {});
    }
  });
  useEffect(() => {
    risen = true;
    const list = ul.current!;
    // every Cover's picture is here: the closed Book needs no placeholder under it (globals.css)
    void Promise.all(Array.from(list.querySelectorAll('img'), (img) => img.decode())).then(
      () => (document.documentElement.dataset.covers = ''),
      () => {},
    );
    let gone = false;
    void riseOver(list).then(() => {
      setRise(false); // so a hidden-then-shown Shelf does not rise again
      void loadAhead(() => gone);
    });
    return () => {
      gone = true;
    };
  }, []);

  // on a phone the Book opens in a layer of its own (book-opens.ts), which changes the Screens itself
  const router = useRouter();
  const openOnPhone = useEffectEvent((e: MouseEvent) => {
    if (e.defaultPrevented || !isPlainClick(e)) return;
    if (!matchMedia(PHONE).matches || matchMedia(REDUCE).matches) return;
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
      data-rise={rise || undefined}
      // in the page's HTML only, as its early script takes it away (`holdRise`); not from that script, as a browser may
      // paint before it runs, and a new one then builds GPU programs for placeholders first (#395)
      data-wait={typeof window === 'undefined' ? '' : undefined}
      suppressHydrationWarning // `data-wait`
    />
  );
}
