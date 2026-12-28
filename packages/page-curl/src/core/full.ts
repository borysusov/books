// A Book with no Board, whose Pages fill the screen edge to edge: a phone's.

import { fadeOf, type Strip } from './crop';
import type { Rect } from './frame';
import type { Area, Fade } from './raster-worker';
import type { Placing } from './textures';

/**
 * A Book whose Pages fill the container edge to edge, with no Board, no Cover and no Back cover (a phone's, crop.ts): the
 * first image of `setPages` stands for the Cover and is never shown.
 */
export type Full = {
  /** Where image `i`'s picture lies on a Page `size` large, CSS px; it may reach past the Page, or leave some of it to strips. */
  place(i: number, size: { w: number; h: number }): Rect;
  /** The strips where that leaves the Page bare, over the picture (`stripsAt`). */
  strips(i: number, size: { w: number; h: number }): Strip[];
};

/** Where `full` lays image `i` and its strips on a Page `size` large, in shares of the Page, as its texture takes them. */
export function placingOf(full: Full, i: number, size: { w: number; h: number }): Placing {
  const share = ({ x, y, w, h }: Rect): Area => [x / size.w, y / size.h, w / size.w, h / size.h];
  const strips = full.strips(i, size).map((strip) => {
    const r = share(strip.r);
    const [x, y, w, h] = r;
    const lines: Record<Strip['to'], Fade['line']> = {
      right: [x, y, x + w, y],
      left: [x + w, y, x, y],
      bottom: [x, y, x, y + h],
      top: [x, y + h, x, y],
    };
    return { r, line: lines[strip.to], stops: fadeOf(strip) };
  });
  return { r: share(full.place(i, size)), strips };
}
