import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../src/core/config';
import { TurnController } from '../src/core/gesture';
import { decide, goOn, landUnseen, settleBack, settleTo, stepLanding, velocity } from '../src/core/release';
import { computeAxis } from '../src/core/sheets';
import { at, bookOf, stageOf, turnOf } from './turns';

describe('velocity', () => {
  const samples = [
    { t: 0, cx: 90, cy: 20 },
    { t: 50, cx: 40, cy: 45 },
  ];

  it('the finger’s way on the Book over its time, and none without a time', () => {
    expect(velocity(stageOf({}), samples)).toEqual({ x: expect.closeTo(-10, 9), y: expect.closeTo(5, 9) });
    expect(velocity(stageOf({}), [samples[0]!])).toEqual({ x: 0, y: 0 });
  });

  it('measured on the Book as asked', () => {
    // a closed Book is twice as large: the same way is half as far
    const project = (cx: number, cy: number, _: number, closed = { front: 1, back: 0 }) => {
      const scale = 100 * (1 + closed.front);
      return { x: cx / scale, y: cy / scale };
    };
    expect(velocity(stageOf({ project }), samples).x).toBeCloseTo(-5, 9);
    expect(velocity(stageOf({ project }), samples, { front: 0, back: 0 }).x).toBeCloseTo(-10, 9);
  });
});

describe('decide', () => {
  const still = { x: 0, y: 0 };
  const [spread, single] = [bookOf({ back: true }), bookOf({ layout: 'single', back: true })];
  const [forth, back] = [turnOf(1, 1), turnOf(1, -1)];

  it('a flick wins over where the Page is, either way', () => {
    const flick = DEFAULTS.flickVelocity + 0.01;
    expect(decide(spread, forth, { x: -flick, y: 0 }, 0.9)).toBe('turned');
    expect(decide(spread, back, { x: flick, y: 0 }, -0.9)).toBe('flat');
    expect(decide(spread, forth, { x: -flick + 0.02, y: 0 }, 0.9)).toBe('flat');
  });

  it('else half the way over decides: the spine on a Spread, the middle of one Page', () => {
    expect([0.01, -0.01].map((x) => decide(spread, forth, still, x))).toEqual(['flat', 'turned']);
    expect([0.51, 0.49].map((x) => decide(single, forth, still, x))).toEqual(['flat', 'turned']);
    for (const book of [spread, single])
      expect([-0.01, 0.01].map((x) => decide(book, back, still, x))).toEqual(['turned', 'flat']);
  });

  it('the back Board goes all the way over, also where one Page is shown', () => {
    expect([0.4, -0.01].map((x) => decide(single, turnOf(3, 1), still, x))).toEqual(['flat', 'turned']);
  });
});

describe('a Sheet let go', () => {
  it('goes on as it was when a click caught it, and otherwise not', () => {
    const t = turnOf(1, 1);
    expect(goOn(t, null)).toBe(false);
    expect(t.target).toBeNull();
    expect(goOn(t, { target: 'turned', v: { x: -3, y: 0 } })).toBe(true);
    expect([t.target, t.s.v]).toEqual(['turned', { x: -3, y: 0 }]);
  });

  it('settles back to the side it came from, from rest', () => {
    for (const [dir, target] of [
      [1, 'flat'],
      [-1, 'turned'],
    ] as const) {
      const t = turnOf(1, dir, { s: { ...at(0.2), v: { x: 5, y: 5 } } });
      settleBack(bookOf({}), t);
      expect([t.target, t.s.v.x, t.s.v.y]).toEqual([target, 0, 0]);
    }
  });

  it('back to flat it is held by its far edge in the same pose, moves along the fold’s normal and rolls no larger', () => {
    const book = bookOf({});
    const t = turnOf(1, 1, { g: { x: 0.7, y: 0.4 }, s: { x: { x: 0.4, y: 0.6 }, v: { x: 1, y: 2 } } });
    computeAxis(book, t);
    const { p0, n, r } = t.axis!;
    settleTo(book, t, 'flat');
    expect(t.g).not.toEqual({ x: 0.7, y: 0.4 });
    expect(t.gEnd).toEqual({ x: -t.g.x, y: t.g.y });
    expect(t.axis!.p0.x * n.x + t.axis!.p0.y * n.y).toBeCloseTo(p0.x * n.x + p0.y * n.y, 6);
    expect([t.axis!.r, t.rCap]).toEqual([expect.closeTo(r, 6), r]);
    expect(t.s.v.x * n.y - t.s.v.y * n.x).toBeCloseTo(0, 9);
    expect(t.s.v.x * n.x + t.s.v.y * n.y).toBeCloseTo(n.x + 2 * n.y, 9);
  });

  it('over to the left, or a Board, it keeps its grab point', () => {
    const page = turnOf(1, 1, { s: at(0.4) });
    settleTo(bookOf({}), page, 'turned');
    const board = turnOf(0, 1, { g: { x: 0.7, y: 0.4 }, s: at(0.4) });
    settleTo(bookOf({ coverW: 1.05 }), board, 'flat');
    expect([page.g, board.g]).toEqual([
      { x: 1, y: 0.75 },
      { x: 0.7, y: 0.4 },
    ]);
  });

  it('lands on its side', () => {
    const t = turnOf(1, 1);
    let frames = 0;
    while (stepLanding(bookOf({}), t, 'turned', 1 / 60)) if (++frames > 200) break;
    expect(frames).toBeGreaterThan(20);
    expect(frames).toBeLessThan(100);
    expect(Math.abs(t.s.x.x + 1)).toBeLessThan(4e-4); // a fraction of a px
  });
});

describe('landUnseen', () => {
  const book = (right: number, target: 'turned' | 'flat' = 'turned', sheet = 1) => {
    const t = turnOf(sheet, 1, {
      target,
      axis: { p0: { x: right - 0.1, y: 0 }, n: { x: 1, y: 0 }, r: 0.1, l: 1 },
    });
    const b = bookOf({ layout: 'single', coverW: 1.05 }, sheet, [t]);
    landUnseen(b);
    return [b.turns.length, b.turned[sheet]];
  };

  it('ends a Turn whose Page has left the screen, all but a sliver', () => {
    expect(book(0.005)).toEqual([0, true]);
    expect(book(0.02)).toEqual([1, false]);
  });

  it('not one on its way back, nor a Board’s', () => {
    expect(book(0.005, 'flat')).toEqual([1, false]);
    expect(book(0.005, 'turned', 0)).toEqual([1, false]);
  });
});

describe('release: the speed a Sheet goes on with', () => {
  /** Drags from `x` by `dx`, `dy` px in 100 ms, lets go, and gives the finger's way across per second and the Sheet's speed. */
  const thrown = (over: object, turned: number, x: number, dx: number, dy = 0) => {
    const c = new TurnController(stageOf(over));
    c.reset(4, turned);
    c.down(1, x, 75, 0);
    for (let i = 1; i <= 10; i++) {
      c.move(1, x + (dx * i) / 10, 75 + (dy * i) / 10, i * 10);
      c.tick(1 / 60);
    }
    c.up(1, x + dx, 75 + dy, 100);
    return c.turns[0]!.s.v;
  };

  it('a Spread’s Page: the finger’s', () => {
    expect(thrown({}, 1, 90, -40, 10)).toEqual({ x: expect.closeTo(-4, 6), y: expect.closeTo(1, 6) });
  });

  it('one Page: only the way across, and twice that for the roll coming back', () => {
    expect(thrown({ layout: 'single' }, 1, 90, -40, 10)).toEqual({ x: expect.closeTo(-4, 6), y: 0 });
    expect(Math.hypot(...Object.values(thrown({ layout: 'single' }, 1, 30, 40)))).toBeCloseTo(8, 1);
  });

  it('a Board: its grab point’s', () => {
    expect(thrown({ coverW: 1 }, 0, 90, -40).x).toBeCloseTo(-4, 1);
  });
});
