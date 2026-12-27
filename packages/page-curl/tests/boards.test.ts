import { describe, expect, it } from 'vitest';
import { boardOff, boardToCatch, boardUnder, boardVelocity, caughtOff, grabBoard } from '../src/core/boards';
import type { Stage } from '../src/core/stage';
import { at, bookOf, turnOf } from './turns';

const boards = { board: 0.03, coverW: 1, back: true, backW: 1 };
/** As from a camera four Page widths up: what stands off the plane looks further out than it is. */
const eye: Partial<Stage> = { ...boards, project: (cx, cy, h) => ({ x: (cx / 100) * (1 - h / 4), y: cy / 100 }) };

describe('boardToCatch', () => {
  it('a Board that falls back, wherever the press is; not one on its way over, nor a Page', () => {
    const back = turnOf(0, 1, { target: 'flat' });
    expect(boardToCatch(bookOf(boards, 0, [back]), 1)).toBe(back);
    const closing = turnOf(0, -1, { target: 'turned' });
    expect(boardToCatch(bookOf(boards, 1, [closing]), 1)).toBe(closing);
    expect(boardToCatch(bookOf(boards, 0, [turnOf(0, 1, { target: 'turned' })]), 1)).toBeUndefined();
    expect(boardToCatch(bookOf(boards, 1, [turnOf(1, 1, { target: 'flat' })]), 2)).toBeUndefined();
  });

  it('any Board in flight where there is no Sheet to Turn', () => {
    const over = turnOf(3, 1, { target: 'turned' });
    expect(boardToCatch(bookOf(boards, 3, [over]), 4)).toBe(over);
    const shut = turnOf(0, -1, { target: 'flat' });
    expect(boardToCatch(bookOf(boards, 1, [shut]), -1)).toBe(shut);
    expect(boardToCatch(bookOf(boards, 3), 4)).toBeUndefined();
  });
});

describe('where the finger is from a Board’s grab point', () => {
  it('lying flat on either side, and upright, seen by the camera', () => {
    const t = turnOf(0, 1);
    const book = bookOf(eye, 0, [t]);
    expect(boardOff(book, t, 80, 75, 0)).toBeCloseTo(-0.2, 9);
    expect(boardOff(book, t, 80, 75, 1)).toBeCloseTo(1.8, 9);
    expect(boardOff(book, t, 80, 75, 0.5)).toBeCloseTo(0.6, 9); // a Page width up: 80 px is 0.6 there
  });

  it('caught in flight it grows all the way, where the plain one first goes back', () => {
    const t = turnOf(0, 1);
    const book = bookOf(eye, 0, [t]);
    const parts = Array.from({ length: 101 }, (_, i) => i / 100);
    const grows = (off: (part: number) => number) => parts.slice(1).every((p, i) => off(p) > off(parts[i]!));
    expect(grows((p) => boardOff(book, t, 150, 75, p))).toBe(false);
    const caught = caughtOff(book, t, 150, 75);
    expect(grows(caught)).toBe(true);
    expect((caught(0.001) - caught(0)) / 0.001).toBeCloseTo(2, 6); // two Page widths for the whole way
    expect(caught(0.5)).toBeCloseTo(boardOff(book, t, 150, 75, 0.5), 9);
  });
});

describe('boardUnder', () => {
  it('keeps the grab point under the finger, and stops at either end', () => {
    const t = turnOf(0, 1);
    const book = bookOf(boards, 0, [t]);
    grabBoard(book, t, false, 100, 75);
    expect(t.board).toEqual({ cx: 100, part: 0, off: 0, caught: false });
    expect(boardUnder(book, t, 100, 75)).toBe(0);
    expect(boardUnder(book, t, 50, 75)).toBeCloseTo(0.25, 6);
    expect([boardUnder(book, t, 140, 75), boardUnder(book, t, -140, 75)]).toEqual([0, 1]);
  });

  it('one caught in flight stays where it is until the finger moves', () => {
    const t = turnOf(0, 1, { s: at(0.9) });
    const book = bookOf(eye, 0, [t]);
    grabBoard(book, t, true, 60, 75);
    expect(boardUnder(book, t, 60, 75)).toBeCloseTo(0.05, 5);
    expect(boardUnder(book, t, 40, 75)).toBeGreaterThan(0.06);
  });

  it('one Page shown, the back Board goes over with a Page’s width of the finger’s way', () => {
    const t = turnOf(3, 1);
    const book = bookOf({ ...boards, layout: 'single' }, 3, [t]);
    grabBoard(book, t, false, 90, 75);
    expect([90, 60, -10, -50, 120].map((cx) => boardUnder(book, t, cx, 75))).toEqual(
      [0, 0.3, 1, 1, 0].map((n) => expect.closeTo(n, 9)),
    );
  });
});

it('boardVelocity: the finger’s speed on the Board’s grab point, and none without a time', () => {
  const t = turnOf(0, 1);
  const book = bookOf(boards, 0, [t]);
  grabBoard(book, t, false, 100, 75);
  const v = boardVelocity(book, t, [
    { t: 0, cx: 60, cy: 75 },
    { t: 100, cx: 40, cy: 75 },
  ]);
  expect(v.x).toBeCloseTo(-2, 3); // 0.2 Page widths in 0.1 s
  expect(v.y).toBe(0);
  expect(boardVelocity(book, t, [{ t: 0, cx: 60, cy: 75 }])).toEqual({ x: 0, y: 0 });
});
