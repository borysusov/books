import { describe, expect, it } from 'vitest';
import {
  closedAt,
  computeAxis,
  countLeft,
  drawOrder,
  firstRight,
  lastLeft,
  MIN_R,
  partOver,
  sideOf,
  turnedPart,
  underSheets,
} from '../src/core/sheets';
import { at, bookOf, turnOf } from './turns';

const boards = { board: 0.03, coverW: 1.05, back: true, backW: 1.05 };

describe('the side a Sheet counts on', () => {
  it('in flight it is where it goes, held where it came from, at rest where it lies', () => {
    const book = bookOf({}, 2, [turnOf(0, -1, { target: 'flat' }), turnOf(2, 1, { target: 'turned' }), turnOf(1, -1)]);
    expect([0, 1, 2, 3].map((j) => sideOf(book, j))).toEqual(['R', 'L', 'L', 'R']);
    expect(sideOf(bookOf({}, 0, [turnOf(0, 1)]), 0)).toBe('R');
  });

  it('the next Sheet either way, and how many are over; at either end there is none', () => {
    const ends = (turned: number) => {
      const book = bookOf({}, turned);
      return [countLeft(book), firstRight(book), lastLeft(book)];
    };
    expect([ends(0), ends(2), ends(4)]).toEqual([
      [0, 0, -1],
      [2, 2, 1],
      [4, 4, 3],
    ]);
  });
});

describe('underSheets', () => {
  it('the top Sheet at rest on each side; -1 and the number of Sheets where a side is empty', () => {
    expect(underSheets(bookOf({}, 2))).toEqual({ left: 1, right: 2 });
    expect(underSheets(bookOf({}, 0))).toEqual({ left: -1, right: 0 });
    expect(underSheets(bookOf({}, 4))).toEqual({ left: 3, right: 4 });
  });

  it('leaves out the Sheets in flight and those between them', () => {
    expect(underSheets(bookOf({}, 2, [turnOf(1, -1)]))).toEqual({ left: 0, right: 2 });
    expect(underSheets(bookOf({}, 2, [turnOf(2, 1)]))).toEqual({ left: 1, right: 3 });
    expect(underSheets(bookOf({}, 1, [turnOf(0, -1), turnOf(2, 1)]))).toEqual({ left: -1, right: 3 });
  });
});

describe('how far over a Sheet is', () => {
  it('a Page: 0 flat, 1 all the way, by the pull its spine allows', () => {
    const book = bookOf({});
    const part = (x: number) => {
      const t = turnOf(1, 1, { s: at(x) });
      computeAxis(book, t);
      return turnedPart(book.stage, t);
    };
    expect([part(1), part(-1)].map((p) => Math.round(p * 1000) / 1000)).toEqual([0, 1]);
    expect(part(0)).toBeCloseTo(0.5, 6);
  });

  it('a Board: by its grab point across, and never past either end', () => {
    const { stage } = bookOf(boards);
    const part = (x: number) => turnedPart(stage, turnOf(0, 1, { s: at(x) }));
    expect([part(1), part(0.5), part(-1)]).toEqual([0, 0.25, 1]);
    expect([part(1.2), part(-1.2)]).toEqual([0, 1]);
  });

  it('a Sheet at rest is 0 or 1', () => {
    const book = bookOf(boards, 1, [turnOf(3, 1, { s: at(0.5) })]);
    expect([0, 1, 3].map((j) => partOver(book, j))).toEqual([1, 0, 0.25]);
  });

  it('the fold lifts most half way over, and not at all lying flat', () => {
    const lift = (x: number) => {
      const t = turnOf(1, 1, { s: at(x) });
      computeAxis(bookOf({}), t);
      return t.lift;
    };
    expect(lift(1)).toBe(0);
    expect(lift(0)).toBeCloseTo(1, 6);
    expect(lift(0.5)).toBeCloseTo(Math.SQRT1_2, 6);
  });
});

it('a fold torn at a corner as far as the spine allows keeps a roll, so the flap stays off the Page', () => {
  const t = turnOf(1, 1, { g: { x: 1, y: 0 }, s: at(0.3, 1.4) });
  computeAxis(bookOf({}), t);
  expect(t.axis!.r).toBeGreaterThanOrEqual(0.99 * MIN_R);
});

describe('closedAt', () => {
  it('open in the middle, closed at the end whose Board lies over the Pages', () => {
    expect([0, 2, 4].map((n) => closedAt(bookOf(boards, n)))).toEqual([
      { front: 1, back: 0 },
      { front: 0, back: 0 },
      { front: 0, back: 1 },
    ]);
    expect(closedAt(bookOf({}, 4))).toEqual({ front: 0, back: 0 }); // no back Board
    expect(closedAt(bookOf({ nSheets: 0 }))).toEqual({ front: 0, back: 0 });
  });

  it('follows a Board in flight, or the part asked about', () => {
    const book = bookOf(boards, 0, [turnOf(0, 1, { s: at(0.5) })]);
    expect(closedAt(book)).toEqual({ front: 0.75, back: 0 });
    expect(closedAt(book, 0, 0.4)).toEqual({ front: 0.6, back: 0 });
  });

  it('under reduced motion it changes at once, whatever part is asked about', () => {
    const turns = [turnOf(0, 1, { s: at(0.5), target: 'turned' })];
    expect(closedAt(bookOf({ ...boards, reducedMotion: true }, 0, turns), 0, 0.4)).toEqual({ front: 0, back: 0 });
  });
});

it('drawOrder: right of the spine the lower Sheet on top, left of it the higher, and those over all others', () => {
  const x = [-0.8, -0.6, 0.6, 0.8];
  const book = bookOf(
    {},
    0,
    [2, 0, 3, 1].map((j) => turnOf(j, 1, { s: at(x[j]!) })),
  );
  book.turns.forEach((t) => computeAxis(book, t));
  expect(drawOrder(book).map((t) => t.sheet)).toEqual([3, 2, 0, 1]);
  expect(drawOrder(bookOf({}))).toEqual([]);
});
