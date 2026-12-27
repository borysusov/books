// Where the Sheets lie: on which side each counts, how far over one in flight is, and what is drawn over what.

import type { Closed } from './frame';
import { axisFromPointer, spineLimit } from './math';
import { foldRadius, isBack, isBoard, spineOf, type Stage } from './stage';
import type { Book, Turn } from './turn';

export const MIN_R = 1e-4; // keeps the flap off the page plane (no z-fighting) when R → 0

/** The side Sheet j counts on: in flight, its Turn's target (a held one: the side it started from). */
export function sideOf({ turns, turned }: Book, j: number): 'L' | 'R' {
  const t = turns.find((x) => x.sheet === j);
  if (!t) return turned[j] ? 'L' : 'R';
  if (t.target === 'turned') return 'L';
  if (t.target === 'flat') return 'R';
  return t.dir === 1 ? 'R' : 'L';
}

/** How many Sheets count on the left. */
export function countLeft(book: Book): number {
  let n = 0;
  for (let j = 0; j < book.stage.nSheets; j++) if (sideOf(book, j) === 'L') n++;
  return n;
}

/** The next Sheet to Turn forward; the number of Sheets when there is none. */
export function firstRight(book: Book): number {
  for (let j = 0; j < book.stage.nSheets; j++) if (sideOf(book, j) === 'R') return j;
  return book.stage.nSheets;
}

/** The next Sheet to Turn back; -1 when there is none. */
export function lastLeft(book: Book): number {
  for (let j = book.stage.nSheets - 1; j >= 0; j--) if (sideOf(book, j) === 'L') return j;
  return -1;
}

/** The top flat page on each side, excluding sheets that are in flight (for the under quads). */
export function underSheets({ stage, turned, turns }: Book): { left: number; right: number } {
  const busy = turns.map((t) => t.sheet);
  // with none in flight every Sheet counts on both sides
  const lo = busy.length ? Math.min(...busy) : Infinity;
  const hi = busy.length ? Math.max(...busy) : -Infinity;
  let right = 0;
  while (right < stage.nSheets && (right <= hi || turned[right])) right++;
  let left = stage.nSheets - 1;
  while (left >= 0 && (left >= lo || !turned[left])) left--;
  return { left, right };
}

/** How far a Sheet in flight is over, 0 (flat on the right) to 1 (flat on the left); 0.5 is about upright. */
export function turnedPart(stage: Stage, t: Turn): number {
  if (isBoard(stage, t.sheet)) return Math.min(1, Math.max(0, (t.g.x - t.s.x.x) / (2 * t.g.x)));
  if (!t.axis) return 0;
  const lMax = spineLimit(t.g, t.axis.n, spineOf(stage));
  return lMax > 0 ? Math.min(1, t.axis.l / lMax) : 0;
}

/** How far over Sheet j is, in flight or not. */
export function partOver({ stage, turned, turns }: Book, j: number): number {
  const t = turns.find((x) => x.sheet === j);
  return t ? turnedPart(stage, t) : Number(!!turned[j]);
}

/**
 * How far the Book is closed at either end, as its Boards lie, or with Sheet `j` `part` of the way over. With
 * `jumpZoom` a Board counts by its side (`sideOf`).
 */
export function closedAt(book: Book, j = -1, part = 0): Closed {
  const over = (k: number) => {
    if (book.params.jumpZoom) return Number(sideOf(book, k) === 'L');
    return k === j ? part : partOver(book, k);
  };
  const last = book.stage.nSheets - 1;
  return { front: last < 0 ? 0 : 1 - over(0), back: isBack(book.stage, last) ? over(last) : 0 };
}

/**
 * The Sheets in flight, bottom to top. On the right the lower Sheet lies on top, on the left the higher one, and a
 * Sheet past the spine is over every Sheet still on the right. Ordering by Sheet alone drew a Sheet turned during
 * another's landing under it (#155).
 */
export function drawOrder({ stage, turns }: Book): Turn[] {
  const over = (t: Turn) => turnedPart(stage, t) >= 0.5;
  return [...turns].sort(
    (a, b) => Number(over(a)) - Number(over(b)) || (over(a) ? a.sheet - b.sheet : b.sheet - a.sheet),
  );
}

/** Lays the Sheet's fold (`axis`, `lift`) where its grab point's image is now. */
export function computeAxis({ stage, params }: Book, t: Turn): void {
  const spine = spineOf(stage);
  t.axis = axisFromPointer(t.g, t.s.x, foldRadius(stage, params), spine, MIN_R, t.rCap);
  if (t.axis) {
    const lMax = spineLimit(t.g, t.axis.n, spine);
    t.lift = Math.sin(Math.PI * Math.min(1, Math.max(0, t.axis.l / lMax)));
  } else t.lift = 0;
}
