// A stiff Board (the Cover, the back Board) under the finger. The Book changes its size and place as a Board closes or
// opens it (#426), so where the finger is on the Book depends on how far over the Board is.

import { boardAngle, type Vec2 } from './math';
import { lastWay, type Sample } from './samples';
import { closedAt, turnedPart } from './sheets';
import { followsEdge, isBoard } from './stage';
import type { Book, Turn } from './turn';

/**
 * The Board in flight that a press catches wherever it lands (#456): one that falls back, as the hand that let it go
 * may take it again, and any where there is no Sheet `j` to Turn. One on its way over leaves the press to the next Page.
 */
export function boardToCatch({ stage, turns }: Book, j: number): Turn | undefined {
  const none = j < 0 || j >= stage.nSheets;
  return turns.find(
    (t) => isBoard(stage, t.sheet) && (none || (t.target !== null && t.target === (t.dir === 1 ? 'flat' : 'turned'))),
  );
}

/** The finger at (cx, cy) takes Board `t`, `caught` in flight or not, where it is. */
export function grabBoard(book: Book, t: Turn, caught: boolean, cx: number, cy: number): void {
  const part = turnedPart(book.stage, t);
  t.board = { cx, part, off: offOf(book, t, caught, cx, cy)(part), caught };
}

const offOf = (book: Book, t: Turn, caught: boolean, cx: number, cy: number): ((part: number) => number) =>
  caught ? caughtOff(book, t, cx, cy) : (part) => boardOff(book, t, cx, cy, part);

/** How far right of a Board's grab point the finger is (page widths), were the Board `part` of the way over. */
export function boardOff(book: Book, t: Turn, cx: number, cy: number, part: number): number {
  const angle = boardAngle(part);
  const closed = closedAt(book, t.sheet, part);
  return book.stage.project(cx, cy, t.g.x * Math.sin(angle), closed).x - t.g.x * Math.cos(angle);
}

/**
 * `boardOff` for a Board caught in flight, growing all the way from 0 to 1. Its own does not: near either end a rising
 * Board comes towards the viewer faster than it goes over, and the Book grows, so its grab point first moves the wrong
 * way on the screen, for up to about 50°. A press there found no place and dropped the Board flat (#456). On those
 * stretches the finger's way counts instead, two Page widths for the whole way over.
 */
export function caughtOff(book: Book, t: Turn, cx: number, cy: number): (part: number) => number {
  const off = (part: number) => boardOff(book, t, cx, cy, part);
  /** Where `off` is lowest (`sign` 1) or highest (-1) between `lo` and `hi`; it has one such place there. */
  const turn = (lo: number, hi: number, sign: 1 | -1) => {
    for (let i = 0; i < 16; i++) {
      const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
      if (sign * off(a) < sign * off(b)) hi = b;
      else lo = a;
    }
    return (lo + hi) / 2;
  };
  const [first, last] = [turn(0, 0.5, 1), turn(0.5, 1, -1)];
  return (part) => {
    const at = Math.min(last, Math.max(first, part));
    return off(at) + 2 * (part - at);
  };
}

/** How far over the finger holds Board `t`. */
export function boardUnder(book: Book, t: Turn, cx: number, cy: number): number {
  const { cx: from, part, off, caught } = t.board;
  if (!followsEdge(book.stage, t)) {
    const open = { front: 0, back: 0 };
    const way = book.stage.project(cx, cy, 0, open).x - book.stage.project(from, cy, 0, open).x;
    return Math.min(1, Math.max(0, part - way));
  }
  // the further over, the further left the grab point lies, so the offset grows: halve towards the grabbed one
  const offAt = offOf(book, t, caught, cx, cy);
  if (offAt(0) >= off) return 0;
  if (offAt(1) <= off) return 1;
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (offAt(mid) < off) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** How fast the finger moves a held Board's grab point's image. */
export function boardVelocity(book: Book, t: Turn, samples: Sample[]): Vec2 {
  const way = lastWay(samples);
  if (!way) return { x: 0, y: 0 };
  const { a, b, dt } = way;
  const perPx = (boardUnder(book, t, b.cx + 1, b.cy) - boardUnder(book, t, b.cx - 1, b.cy)) / 2;
  return { x: (-2 * t.g.x * perPx * (b.cx - a.cx)) / dt, y: 0 };
}
