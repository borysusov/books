'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { loadCurl, PHONE, REDUCE } from '../opening/Opening';
import { glass } from '../opening/phone';
import { coverFor } from '../opening/Picture';
import { cameFrom } from '../opening/position-memory';
import { endRehearsal, popupOpen, popupsClosed, rehearse } from '../opening/rehearsal';
import { holdEarlyTaps, playHeldTap } from './shelf-early';
import { HOLD, loadInOrder, openingPictures, riseOver, type Preload } from './shelf-order';

let risen = false; // the entrance runs once per page load

/** The curl's code (#209) and its WebGL set-up (#239), so neither lands in the Opening; again for each next viewer. */
const graphics = () => loadCurl().then((m) => m.warmUp(undefined, glass().h));

/**
 * The Shelf's list, labelled in the Site language: `data-rise` gives the Covers their entrance on the first load only
 * (globals.css). It loads what an Opening needs after that (`loadInOrder`, #384); `preload`: each Book's first Pages.
 */
export function ShelfList({
  preload,
  slugs,
  ...props
}: ComponentProps<'ul'> & { preload: Preload[]; slugs: string[] }) {
  const t = useTranslations('Home');
  const [rise, setRise] = useState(!risen);
  const ul = useRef<HTMLUListElement>(null);
  const books = useEffectEvent(() => preload);
  // back from a Book whose Cover lay further along the row: there again before the Opening's reverse looks for it
  const comeBack = useEffectEvent(() => {
    const from = cameFrom();
    // or Safari paints the Covers' placeholders first, in the picture the Page shrinks into
    if (from && matchMedia(PHONE).matches)
      for (const img of ul.current?.querySelectorAll('img') ?? []) img.decoding = 'sync';
    const cover = from && (ul.current?.children[slugs.indexOf(from)] as HTMLElement | undefined);
    const own = cover && cover.querySelector('img');
    // the Book screen on a phone has loaded this very Cover (`shelfCover`); on a wider one there is none
    if (own) coverFor(own, { srcSet: own.parentElement!.querySelector('source')!.srcset, sizes: '' });
    if (cover && ul.current!.scrollWidth > ul.current!.clientWidth)
      cover.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'start' });
  });
  useLayoutEffect(() => {
    comeBack();
  }, []);
  useEffect(() => {
    risen = true;
    const list = ul.current!;
    const up = riseOver(list);
    // dropped once the Covers are up, so a hidden-then-shown Shelf does not rise again
    void up.then(() => setRise(false));
    // the Shelf came by a link, not a page load, or shows again: no rise and no rehearsal, but a tap waits all the same,
    // for the next viewer's graphics and any picture not in yet (#425)
    const again = !window.__shelf || !!window.__shelf.live;
    holdEarlyTaps(list);
    const early = window.__shelf!;
    early.live = false;
    // the Book under the pointer, touched or in focus loads next
    let pointed: number | undefined;
    const placeOf = (el: EventTarget | null) => {
      const i = Array.from(list.children).findIndex((li) => li.contains(el as Node | null));
      return i < 0 ? undefined : i;
    };
    const point = (e: Event) => (pointed = placeOf(e.target) ?? pointed);
    const POINT = ['pointerover', 'pointerdown', 'focusin'] as const;
    for (const type of POINT) list.addEventListener(type, point, { passive: true });
    // every Cover's picture is here: the closed Book needs no placeholder under it (globals.css)
    void Promise.all(Array.from(list.querySelectorAll('img'), (i) => i.decode())).then(
      () => (document.documentElement.dataset.covers = ''),
      () => {},
    );
    let over = false; // the Opening can play, or the Shelf was left: a rehearsal now would cut into it
    const play = () => {
      over = true;
      endRehearsal(); // a tap let go at `HOLD` may come in the middle of it
      playHeldTap(list);
    };
    const stop = loadInOrder(
      early,
      {
        risen: up,
        // one after the other: side by side, making the WebGL context stops the page until the rehearsal's programs are done
        graphics: async () => {
          if (again || matchMedia(REDUCE).matches) return graphics(); // drawn before, or nothing grows
          void loadCurl().catch(() => {}); // its code meanwhile
          // under a Book info or a menu, opened as the Covers rose, the rehearsal would show over it (#413): it waits, and
          // the curl does not, so a Book opened right after it closes has that ready
          const made = popupOpen() ? graphics() : undefined;
          await made?.catch(() => {});
          await popupsClosed();
          if (!over) await rehearse(Array.from(list.querySelectorAll('picture')).slice(0, 3)).catch(() => {});
          return made ?? graphics();
        },
        books: books().length,
        pictures: (i) => openingPictures(books()[i]!),
        pointed: () => pointed,
        held: () => Array.from(list.children).findIndex((li) => li.hasAttribute('data-held')),
        play,
      },
      again ? 0 : HOLD,
    );
    // reduced motion: no Opening to keep smooth, so a tap waits for hydration only
    if (matchMedia(REDUCE).matches) {
      play();
      if (again) {
        void graphics().catch(() => {});
        for (const b of books()) void openingPictures(b);
      }
    }
    return () => {
      over = true;
      stop();
      for (const type of POINT) list.removeEventListener(type, point);
      endRehearsal();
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
