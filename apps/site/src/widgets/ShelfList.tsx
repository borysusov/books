'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { loadCurl, PHONE, REDUCE } from '../opening/Opening';
import { openBook, shelfShown } from '../opening/book-opens';
import { glass } from '../opening/safari-bars';
import { coverFor } from '../opening/Picture';
import { cameFrom } from '../opening/position-memory';
import { playEarlyTap, tapOnLift } from './shelf-early';
import { openingPictures, riseOver, type Preload } from './shelf-order';

let risen = false; // the entrance runs once per page load

/** The curl's code (#209) and its WebGL set-up (#239), so neither lands in the Opening; again for each next viewer. */
const graphics = () => loadCurl().then((m) => m.warmUp(undefined, glass().h));

/**
 * After a swipe the row goes on to the next Cover by itself: Safari takes every touch during its own glide (0.75 s) to stop
 * it, and the page never hears of the tap. Returns its stop. (Chrome ends the touch as it scrolls, and glides itself.)
 */
function glide(list: HTMLElement): () => void {
  let from = { x: 0, left: 0 };
  const down = (e: TouchEvent) => (from = { x: e.touches[0]!.clientX, left: list.scrollLeft });
  const up = (e: TouchEvent) => {
    const [one, two] = list.children as unknown as HTMLElement[];
    if (e.cancelable || e.touches.length || list.scrollLeft === from.left || !two || matchMedia(REDUCE).matches) return;
    const step = two.offsetLeft - one!.offsetLeft;
    const to = e.changedTouches[0]!.clientX < from.x ? Math.ceil : Math.floor;
    list.scrollTo({ left: to(list.scrollLeft / step) * step, behavior: 'smooth' });
  };
  list.addEventListener('touchstart', down, { passive: true });
  list.addEventListener('touchend', up);
  return () => {
    list.removeEventListener('touchstart', down);
    list.removeEventListener('touchend', up);
  };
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
  const books = useEffectEvent(() => preload);
  // back from a Book whose Cover lay further along the row: there again before the Book closes onto it
  const comeBack = useEffectEvent(() => {
    const from = cameFrom();
    // or Safari paints the Covers' placeholders first, as the Book closes
    if (from && matchMedia(PHONE).matches)
      for (const img of ul.current?.querySelectorAll('img') ?? []) img.decoding = 'sync';
    const cover = from && (ul.current?.children[slugs.indexOf(from)] as HTMLElement | undefined);
    const own = cover && cover.querySelector('img');
    // the Book screen on a phone has loaded this very Cover (`shelfCover`); on a wider one there is none
    if (own) coverFor(own, { srcSet: own.parentElement!.querySelector('source')!.srcset, sizes: '' });
    if (cover && ul.current!.scrollWidth > ul.current!.clientWidth)
      cover.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'start' });
    if (cover) shelfShown(cover.querySelector('a')!);
  });
  useLayoutEffect(() => {
    comeBack();
  }, []);
  // on a phone the Book opens in a layer of its own (book-opens.ts), which changes the Screens itself
  const router = useRouter();
  const onOpen = useEffectEvent((e: MouseEvent) => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (!matchMedia(PHONE).matches || matchMedia(REDUCE).matches) return;
    const a = e.target instanceof Element ? e.target.closest('a') : null;
    const li = a?.closest('li');
    const href = a?.getAttribute('href');
    if (!li || !href?.includes('/books/') || href.includes('/edit/')) return;
    const i = Array.from(ul.current!.children).indexOf(li);
    e.preventDefault();
    e.stopPropagation();
    void openBook(slugs[i]!, li.querySelector('a')!, preload[i]!, () => router.push(href));
  });
  useEffect(() => {
    risen = true;
    const list = ul.current!;
    const open = (e: MouseEvent) => onOpen(e);
    list.addEventListener('click', open, true); // before the link's own
    list.addEventListener('touchend', tapOnLift);
    const stopGlide = glide(list);
    // every Cover's picture is here: the closed Book needs no placeholder under it (globals.css)
    void Promise.all(Array.from(list.querySelectorAll('img'), (i) => i.decode())).then(
      () => (document.documentElement.dataset.covers = ''),
      () => {},
    );
    let left = false;
    void riseOver(list).then(async () => {
      setRise(false); // so a hidden-then-shown Shelf does not rise again
      // ahead of a tap, which waits for none of it
      if (!left) void graphics().catch(() => {});
      for (const book of books()) {
        if (left) return;
        await openingPictures(book).catch(() => {});
      }
    });
    playEarlyTap(list);
    return () => {
      left = true;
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
