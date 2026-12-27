import { describe, expect, it } from 'vitest';
import { DEFAULTS, ONE_PAGE } from '../src/core/config';
import { fingerOn, steady, take } from '../src/core/follow';
import { TurnController } from '../src/core/gesture';
import { deformPoint } from '../src/core/math';
import { edgeTilt } from '../src/core/pull';
import type { Stage } from '../src/core/stage';
import type { Pointer, Turn } from '../src/core/turn';
import { at, bookOf, stageOf, turnOf } from './turns';

/** From a camera four Page widths up. */
const eye = { project: (cx: number, cy: number, h: number) => ({ x: (cx / 100) * (1 - h / 4), y: cy / 100 }) };
const make = (over: Partial<Stage>, turned = 1) => {
  const c = new TurnController({ ...DEFAULTS }, stageOf(over));
  c.reset(4, turned);
  return c;
};

describe('steady', () => {
  const g = { x: 1, y: 0.75 }; // the middle of the edge

  it('a short pull from the middle tilts by the share of the edge zone it has come', () => {
    expect(steady(g, { x: 0.95, y: 0.85 }, 1.5, 0.2)).toEqual({ x: 0.95, y: expect.closeTo(0.775, 9) });
    expect(steady(g, { x: 1, y: 0.85 }, 1.5, 0.2)).toEqual({ x: 1, y: 0.75 });
  });

  it('a pull past the edge zone, or from a corner, is followed exactly', () => {
    expect(steady(g, { x: 0.8, y: 0.85 }, 1.5, 0.2)).toEqual({ x: 0.8, y: 0.85 });
    for (const y of [0, 1.5]) expect(steady({ x: 1, y }, { x: 0.99, y: 0.7 }, 1.5, 0.2)).toEqual({ x: 0.99, y: 0.7 });
  });

  it('it is the same from the upper and the lower half', () => {
    expect(steady({ x: 1, y: 0.3 }, { x: 0.96, y: 0.4 }, 1.5, 0.2).y).toBeCloseTo(0.35, 9);
    expect(steady({ x: 1, y: 1.2 }, { x: 0.96, y: 1.1 }, 1.5, 0.2).y).toBeCloseTo(1.15, 9);
  });
});

it('fingerOn: at the height of the point it holds; on the Book for a flat Page, or a roll', () => {
  const axis = { p0: { x: 0.8, y: 0 }, n: { x: 1, y: 0 }, r: 0.1, d: 0.2, l: 0.3 };
  const height = deformPoint({ x: 1, y: 0.75 }, axis).z;
  const book = bookOf({ ...eye, layout: 'single' }, 1);
  expect(fingerOn(book, turnOf(1, 1), 60, 30)).toEqual({ x: 0.6, y: 0.3 });
  expect(fingerOn(book, turnOf(1, 1, { axis }), 60, 30).x).toBeCloseTo(0.6 * (1 - height / 4), 9);
  expect(fingerOn(book, turnOf(1, -1, { axis }), 60, 30).x).toBe(0.6);
});

describe('take: one Page as it lies', () => {
  /** Turn `t` taken at (cx, 75), where the press was. */
  const taken = (t: Turn, cx: number, catchUp: boolean) => {
    const ptr = {
      downX: cx,
      downY: 75,
      fresh: false,
      tip: false,
      catchUp,
      held: null,
      lag: null,
    } as unknown as Pointer;
    take(bookOf({ layout: 'single' }, 1, [t]), ptr, t, cx, 75);
    return [ptr.held!.off, ptr.lag!.s.x.x];
  };

  it('by its edge it keeps its distance from the finger, from elsewhere it comes to it', () => {
    expect(taken(turnOf(1, 1, { s: at(0.7) }), 90, false)).toEqual([expect.closeTo(-0.2, 9), expect.closeTo(0, 9)]);
    expect(taken(turnOf(1, 1, { s: at(0.7) }), 50, true)).toEqual([0, expect.closeTo(0.2, 9)]);
  });

  it('coming back and already flat, it has no roll: its edge counts', () => {
    expect(taken(turnOf(1, -1, { s: at(1) }), 90, false)[0]).toBeCloseTo(0.1, 9);
  });
});

describe('a held Page', () => {
  it('Spread: its grabbed point stays under the finger, seen by the camera', () => {
    const c = make(eye);
    c.down(1, 95, 75, 0);
    c.move(1, 60, 75, 100);
    c.tick(1 / 60);
    const { g, axis } = c.turns[0]!;
    const image = deformPoint(g, axis!);
    expect((100 * image.x) / (1 - image.z / 4)).toBeCloseTo(60, 3);
  });

  it('Spread: from the middle its edge has come most of the way half through the catch-up', () => {
    const c = make({});
    c.down(1, 50, 75, 0);
    c.move(1, 40, 75, 10);
    c.tick(DEFAULTS.catchUp / 2);
    // (1 + 3.5)·e^(−3.5) of the way from the edge to the finger is left
    expect(c.turns[0]!.s.x.x).toBeCloseTo(0.4 + 0.6 * 4.5 * Math.exp(-3.5), 2);
  });

  it('one Page: the tilt eases to the finger’s', () => {
    const c = make({ layout: 'single' });
    const tilt = (frames: number) => {
      for (let i = 0; i < frames; i++) c.tick(ONE_PAGE.tiltEase);
      const { n } = c.turns[0]!.axis!;
      return Math.atan2(n.y, n.x);
    };
    c.down(1, 95, 75, 0);
    c.move(1, 65, 75, 10);
    expect(tilt(20)).toBeCloseTo(0, 6);
    c.move(1, 65, 105, 500);
    const first = tilt(1);
    const all = tilt(40);
    expect(Math.abs(all)).toBeGreaterThan(0.3);
    expect(first / all).toBeCloseTo(1 - Math.exp(-1), 3);
  });

  it.each([
    ['upper', 100, 30],
    ['upper', 100, -30],
    ['lower', 50, 30],
    ['lower', 50, -30],
  ])('one Page: far over in the %s half, its tilt keeps both ends off the spine (from %i by %i)', (_, y, dy) => {
    const c = make({ layout: 'single' });
    c.down(1, 95, y, 0);
    for (let i = 1; i <= 100; i++) {
      c.move(1, 95 - 0.8 * i, y + (dy * i) / 100, 16 * i);
      c.tick(1 / 60);
    }
    for (let i = 0; i < 40; i++) c.tick(1 / 60);
    const { n } = c.turns[0]!.axis!;
    const [x, up, below] = [0.15, dy / 100, (y + dy) / 100];
    const hold = { pull: 0.95 - x, up, above: 1.5 - below, below, fold: (0.95 + x) / 2, lean: 0 };
    expect(Math.atan2(n.y, n.x)).toBeCloseTo(edgeTilt(hold), 4);
  });

  it('one Page: pulled back tilted, the roll’s edge at the finger’s height is by the finger', () => {
    const c = make({ layout: 'single' }, 2);
    c.down(1, 30, 75, 0);
    for (let i = 1; i <= 60; i++) {
      c.move(1, 30 + 0.5 * i, 75 + 0.5 * i, 16 * i);
      c.tick(1 / 60);
    }
    const { p0, n, r } = c.turns[0]!.axis!;
    expect(Math.abs(n.y)).toBeGreaterThan(0.1);
    expect(p0.x + (r - (1.05 - p0.y) * n.y) / n.x).toBeCloseTo(0.6, 4);
  });

  it('one Page taken in its edge zone keeps its place under the finger', () => {
    const c = make({ layout: 'single' });
    c.down(1, 85, 75, 0);
    for (let i = 1; i <= 30; i++) {
      c.move(1, 85 - i, 75, 16 * i);
      c.tick(1 / 60);
    }
    expect(c.turns[0]!.s.x.x).toBeCloseTo(c.turns[0]!.g.x - 0.3, 3);
  });
});
