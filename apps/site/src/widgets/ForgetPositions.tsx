'use client';

import type { Box } from '@books/page-curl/frame';
import type { ImageVariant } from '@books/page-curl/pick';
import { useEffect, useEffectEvent } from 'react';
import { copyUrl } from '../opening/face';
import { loadCurl, WIDE } from '../opening/Opening';
import { leaveShelf, showShelf } from '../opening/position-memory';

/** What the Shelf preloads of a Book: the Pages its Cover Turn shows (the Cover and first Page or Spread). */
export type Preload = { aspect: number; pages: ImageVariant[][] };

/**
 * The Book screen's box for the Book, guessed on the Shelf from the window (globals.css `.book-screen`): on a phone
 * the Book has the screen less its side padding; elsewhere less the bar, the Title rows and the Turn row too.
 * ponytail: measured at 1280×800 and 390×844 (52 × 171 px, 8 × 0 px); a longer Title or a safe area changes it a
 * little, so a copy is missed only when the Book's size sits at a copy's edge. Measure the Book screen if that matters.
 */
const guessBox = (): Box =>
  matchMedia('(width < 40rem), (max-height: 499.98px)').matches
    ? { w: innerWidth - 8, h: innerHeight }
    : { w: innerWidth - 52, h: innerHeight - 171 };

/**
 * On the home screen: a Book opened from the Shelf always starts over, with the Opening and the Cover Turn (#195).
 * It tells Position memory the Shelf shows (the Opening, #11), and preloads each Book's first Pages once the Shelf's
 * own images are in, as the copies the viewer will load, so the Cover Turns as the Opening lands on a slow
 * connection too (#241).
 */
export function ForgetPositions({ preload }: { preload: Preload[] }) {
  const go = useEffectEvent(() => {
    const wide = matchMedia(WIDE).matches;
    const box = guessBox();
    for (const b of preload) {
      for (const i of b.pages.keys()) {
        const img = new Image();
        img.fetchPriority = 'low';
        img.src = copyUrl(b, i, wide, box);
      }
    }
  });
  useEffect(() => {
    const listener = () => go();
    if (document.readyState === 'complete') go();
    else addEventListener('load', listener, { once: true });
    return () => removeEventListener('load', listener);
  }, []);
  useEffect(() => {
    // the curl's code while the Shelf shows, so the Cover Turns right after the Opening, with no download (#209), and
    // its WebGL set-up, a long task that would otherwise land in the Opening or between it and the Turn (#239)
    void loadCurl().then((m) => m.warmUp());
    showShelf();
    // Next hides the home screen it leaves, which runs this cleanup
    return leaveShelf;
  });
  return null;
}
