import { describe, expect, it } from 'vitest';
import { DEFAULTS, ONE_PAGE } from '../src/core/config';
import { TurnController } from '../src/core/gesture';
import { chooseSheet, grab, grabPoint, hit, startTurn, takesTip, type Hit } from '../src/core/press';
import { at, bookOf, stageOf, turnOf } from './turns';

const boards = { board: 0.03, coverW: 1.05, back: true, backW: 1.08 };

describe('hit: where a press lands', () => {
  it('on the Page the point itself, beside it the nearest one', () => {
    const book = bookOf({}, 2);
    expect(hit(book, 50, 75)).toMatchObject({ raw: { x: 0.5, y: 0.75 }, f: { x: 0.5, y: 0.75 }, outside: false });
    expect(hit(book, 120, 160)).toMatchObject({ raw: { x: 1.2, y: 1.6 }, f: { x: 1, y: 1.5 }, outside: true });
    expect(hit(book, -120, -10)).toMatchObject({ f: { x: -1, y: expect.closeTo(0) }, outside: true });
  });

  it('one Page shown ends at its spine', () => {
    expect(hit(bookOf({ layout: 'single' }, 2), -10, 75)).toMatchObject({ f: { x: 0, y: 0.75 }, outside: true });
  });

  it('a closed Book is as large as its Board, on the side it lies', () => {
    expect(hit(bookOf(boards, 0), 104, -2)).toMatchObject({ f: { x: 1.04, y: -0.02 }, outside: false });
    expect(hit(bookOf(boards, 0), 110, -9)).toMatchObject({ f: { x: 1.05, y: -0.03 }, outside: true });
    expect(hit(bookOf(boards, 4), -107, 152)).toMatchObject({ f: { x: -1.07, y: 1.52 }, outside: false });
    expect(hit(bookOf(boards, 4), -120, 152)).toMatchObject({ f: { x: -1.08, y: 1.52 }, outside: true });
    expect(hit(bookOf(boards, 2), 104, -2)).toMatchObject({ f: { x: 1, y: expect.closeTo(0) }, outside: true }); // open: the Page
  });

  it('the edge zones lie by the outer edges, not by the spine', () => {
    const edges = (over: object, xs: number[]) => xs.map((x) => hit(bookOf(over, 2), x, 75).edge);
    expect(edges({}, [-90, -70, 0, 70, 90])).toEqual([true, false, false, false, true]);
    expect(edges({ layout: 'single' }, [10, 30, 70, 90])).toEqual([true, false, false, true]);
  });

  it('forward: the right Page, the right half of one Page, and of the closed Back cover', () => {
    const forward = (over: object, turned: number, xs: number[]) =>
      xs.map((x) => hit(bookOf(over, turned), x, 75).forward);
    expect(forward({}, 2, [-1, 0])).toEqual([false, true]);
    expect(forward({ layout: 'single' }, 2, [49, 50])).toEqual([false, true]);
    expect(forward({ ...boards, layout: 'single' }, 4, [-51, -50])).toEqual([false, true]);
  });
});

describe('chooseSheet', () => {
  it('the next Sheet forward, the last turned one back', () => {
    const book = bookOf({}, 2);
    expect(chooseSheet(book, true)).toEqual({ sheet: 2, dir: 1, caught: undefined });
    expect(chooseSheet(book, false)).toEqual({ sheet: 1, dir: -1, caught: undefined });
  });

  it('none past either end', () => {
    expect(chooseSheet(bookOf({}, 4), true).sheet).toBe(4);
    expect(chooseSheet(bookOf({}, 0), false).sheet).toBe(-1);
  });

  it('catches that Sheet in flight, first of all one that is held still, then a Board that falls back', () => {
    const page = turnOf(1, 1, { target: 'flat' });
    const cover = turnOf(0, 1, { target: 'flat' });
    const held = turnOf(2, 1);
    expect(chooseSheet(bookOf(boards, 1, [page]), true).caught).toBe(page);
    expect(chooseSheet(bookOf(boards, 1, [page]), false).caught).toBeUndefined();
    expect(chooseSheet(bookOf(boards, 0, [page, cover]), true).caught).toBe(cover);
    expect(chooseSheet(bookOf(boards, 0, [page, cover, held]), true).caught).toBe(held);
  });
});

describe('the point a press takes a Sheet by', () => {
  const on = (x: number, over: Partial<Hit> = {}): Hit => {
    const f = { x, y: 0.4 };
    return { raw: f, f, outside: false, edge: false, forward: x > 0, ...over };
  };
  const [spread, single] = [stageOf(boards), stageOf({ ...boards, layout: 'single' })];

  it('a Page: where the finger is, mirrored on a turned one; its edge when that comes to the finger', () => {
    expect(grabPoint(spread, 1, 1, on(0.7), false)).toEqual({ x: 0.7, y: 0.4 });
    expect(grabPoint(spread, 1, -1, on(-0.7), false)).toEqual({ x: 0.7, y: 0.4 });
    expect(grabPoint(spread, 1, 1, on(0.7), true)).toEqual({ x: 1, y: 0.4 });
    expect(grabPoint(spread, 1, -1, on(-0.7), true)).toEqual({ x: 1, y: 0.4 });
    expect(grabPoint(single, 1, -1, on(0.2), false)).toEqual({ x: 1, y: 0.4 });
  });

  it('a Board: where the finger is in the edge zone, at least half way out, or its edge', () => {
    expect(grabPoint(spread, 0, -1, on(-0.9, { edge: true }), false).x).toBe(0.9);
    expect(grabPoint(single, 3, -1, on(0.1, { edge: true }), false).x).toBe(0.5);
    expect(grabPoint(spread, 0, 1, on(0.6), true).x).toBe(1);
    expect(grabPoint(spread, 0, 1, on(1, { edge: true, outside: true }), false).x).toBe(1);
  });

  it('from beside the Page the Page follows the finger’s way, from on it the finger itself', () => {
    const book = bookOf({}, 1);
    const margin = startTurn(book, { sheet: 1, dir: 1 }, hit(book, 120, 75), false, 120, 75);
    expect(margin).toMatchObject({ corrected: false, anchorP: { x: 1, y: 0.75 }, anchorF: { x: 1.2, y: 0.75 } });
    expect(book.turns).toEqual([margin]);
    expect(startTurn(book, { sheet: 2, dir: 1 }, hit(book, 90, 75), false, 90, 75).corrected).toBe(true);
  });

  it('grabbed on the Book a Board’s edge comes under the finger; from beside it keeps its distance', () => {
    const cover = (cx: number) => {
      const book = bookOf(boards, 0);
      return startTurn(book, { sheet: 0, dir: 1 }, hit(book, cx, 75), false, cx, 75).board.off;
    };
    expect(cover(60)).toBe(0);
    expect(cover(130)).toBeCloseTo(0.3, 9);
  });

  it('grab stops a Sheet in flight where it is, and tells how it moved', () => {
    const t = turnOf(1, 1, { target: 'turned', s: { ...at(0.3), v: { x: -4, y: 1 } } });
    expect(grab(bookOf({}, 1, [t]), t, { x: 0.8, y: 0.2 }, 80, 20)).toEqual({ target: 'turned', v: { x: -4, y: 1 } });
    expect(t).toMatchObject({ target: null, s: at(0.3), anchorP: { x: 0.3, y: 0.75 }, anchorF: { x: 0.8, y: 0.2 } });
  });
});

describe('takesTip', () => {
  const phone = stageOf({ layout: 'single', pageH: 2.16 });
  const near = ONE_PAGE.tipAlong - 0.01;

  it('near a corner of one paper Page, not in the middle, further in, or on a Spread', () => {
    expect(takesTip(phone, { x: 0.9, y: near }, 1, null)).toBe(true);
    expect(takesTip(phone, { x: 0.9, y: 2.16 - near }, 1, null)).toBe(true);
    expect(takesTip(phone, { x: 0.9, y: near + 0.02 }, 1, null)).toBe(false);
    expect(takesTip(phone, { x: 1 - ONE_PAGE.tipAcross - 0.01, y: near }, 1, null)).toBe(false);
    expect(takesTip(stageOf({ pageH: 2.16 }), { x: 0.9, y: near }, 1, null)).toBe(false);
  });

  it('a low Page keeps its middle half', () => {
    const low = stageOf({ layout: 'single', pageH: 0.8 });
    expect([0.19, 0.21].map((y) => takesTip(low, { x: 0.9, y }, 1, null))).toEqual([true, false]);
  });

  it('of a Page whose corner is up, only by that corner', () => {
    const up = turnOf(1, 1, { g: { x: 1, y: 0 } });
    expect(takesTip(phone, { x: 0.9, y: 0.1 }, 1, up)).toBe(true);
    expect(takesTip(phone, { x: 0.9, y: 2.1 }, 1, up)).toBe(false);
  });
});

describe('what a press does where one Page is shown', () => {
  const make = (over = {}, turned = 1) => {
    const c = new TurnController({ ...DEFAULTS }, stageOf({ layout: 'single', ...over }));
    c.reset(4, turned);
    return c;
  };

  it('forward it leaves a Page that has left the screen to land; back it ends that Turn, and takes the Page', () => {
    for (const [x, sheets] of [
      [90, [1, 2]],
      [30, [1]],
    ] as const) {
      const c = make();
      c.next();
      for (let i = 0; i < 25; i++) c.tick(1 / 60);
      expect(c.turns).toHaveLength(1);
      const before = c.turns[0];
      c.down(1, x, 75, 0);
      expect(c.turns.map((t) => t.sheet)).toEqual(sheets);
      expect(c.turns[0] === before).toBe(x === 90);
    }
  });

  it('the back Board goes with the finger’s way at once, with nothing to catch up', () => {
    const c = make(boards, 3);
    c.down(1, 60, 75, 0);
    c.move(1, 40, 75, 16);
    c.tick(1 / 60);
    expect(c.turnedPart(c.turns[0]!)).toBeCloseTo(0.2, 6);
  });

  it('a steep drag away from a corner takes no tip', () => {
    const c = make();
    c.down(1, 90, 10, 0);
    c.move(1, 98, 30, 16);
    expect(c.pointer).toBeNull();
    const pulled = make();
    pulled.down(1, 90, 10, 0);
    pulled.move(1, 82, 30, 16);
    expect(pulled.pointer?.state).toBe('dragging');
  });

  it('a click on a Sheet that may not Turn yet asks for it once; one beside the Page does not', () => {
    for (const [x, times] of [
      [90, 1],
      [120, 0],
    ] as const) {
      const c = make();
      let asked = 0;
      c.mayTurn = (_sheet, _dir, press) => {
        if (!press) asked++;
        return false;
      };
      c.down(1, x, 75, 0);
      c.up(1, x, 75, 50);
      expect(asked).toBe(times);
    }
  });
});
