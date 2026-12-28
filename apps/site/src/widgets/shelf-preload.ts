import type { Box } from '@books/page-curl/frame';
import { keepPicture } from '@books/page-curl/pictures';
import { copyUrl } from '../opening/face';
import { loadPicture } from '../opening/picture-store';
import { PHONE, WIDE } from '../opening/Opening';
import type { Look } from '../opening/book-layer';
import { phoneOpening } from '../opening/phone';
import { glass } from '../opening/safari-bars';

/** What the Shelf loads ahead of a Book: the Cover and the first Pages, to the first Spread a phone shows (`openingPages`). */
export type Preload = Look;

/** Resolves once the Shelf's rise is over: at once with none (reduced motion, or it ended before the Shelf hydrated). */
export const riseOver = (ul: Element): Promise<unknown> =>
  Promise.allSettled(
    ul
      .getAnimations({ subtree: true })
      .filter((a) => (a as CSSAnimation).animationName === 'shelf-rise')
      .map((a) => a.finished),
  );

/**
 * The Book screen's box for the Book, guessed on the Shelf from the window (globals.css `.book-screen`): in a small
 * window the Book has the screen less its side padding and a row of controls above and below (#437), on its side less the row
 * below and the back arrow's room; elsewhere less the bar, the Title rows and the Turn row too.
 * Known limit: measured at 1280×800 (52 × 171 px), a small window's from the CSS; a longer Title or a safe area changes it a
 * little, so a copy is missed only when the Book's size sits at a copy's edge. Measure the Book screen if that matters.
 */
export const guessBox = (): Box => {
  const room = { x: 0, y: 0, w: innerWidth, h: innerHeight }; // for the closed Book, whose size alone counts here
  if (matchMedia('(width >= 34rem) and (max-height: 499.98px)').matches)
    return { w: innerWidth - 96, h: innerHeight - 44, room };
  return matchMedia('(width < 40rem), (max-height: 499.98px)').matches
    ? { w: innerWidth - 8, h: innerHeight - 88, room }
    : { w: innerWidth - 52, h: innerHeight - 171, room };
};

/**
 * Loads a Book's first Pages, as the copies the viewer will load, and keeps them for it, so the Cover Turns as the Opening
 * lands on a slow connection too (#241). Resolves once they are in, or failed.
 */
export function openingPictures(b: Preload): Promise<unknown> {
  if (matchMedia(PHONE).matches)
    return Promise.all(phoneOpening(b, glass()).map((url) => Promise.all([keepPicture(url), loadPicture(url)])));
  const wide = matchMedia(WIDE).matches;
  const box = guessBox();
  // the Cover and the first Page or Spread: a phone may need later ones
  return Promise.all(b.pages.slice(0, 3).map((_, i) => keepPicture(copyUrl(b, i, wide, box))));
}
