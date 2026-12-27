import { describe, expect, it } from 'vitest';
import { cornerAt, HOVER, stepPeek } from '../src/core/corners';
import type { Peek } from '../src/core/turn';
import { stageOf, turnOf } from './turns';

describe('cornerAt', () => {
  const spread = stageOf({});

  it('the nearest corner, near either Page’s outer edge', () => {
    expect(cornerAt(spread, 90, 80)).toEqual({ dir: 1, top: true });
    expect(cornerAt(spread, 90, 70)).toEqual({ dir: 1, top: false });
    expect(cornerAt(spread, -90, 80)).toEqual({ dir: -1, top: true });
  });

  it('from 0.8 of a Page out to its edge, and no higher or lower than the Page', () => {
    expect([79, 80, 100, 101].map((x) => cornerAt(spread, x, 10) !== null)).toEqual([false, true, true, false]);
    expect([-1, 0, 150, 151].map((y) => cornerAt(spread, 90, y) !== null)).toEqual([false, true, true, false]);
  });

  it('one Page shown: not on the left, where its turned Pages lie off the screen', () => {
    expect(cornerAt(stageOf({ layout: 'single' }), -90, 80)).toBeNull();
  });
});

describe('stepPeek', () => {
  const run = (dir: 1 | -1, y: number, left: number, frames: number) => {
    const t = turnOf(1, dir);
    Object.assign(t, { g: { x: 1, y }, gEnd: { x: -1, y } });
    t.s.x = dir === 1 ? { ...t.g } : { ...t.gEnd };
    const peek: Peek = { how: HOVER, corner: { dir, top: y > 0 }, left, rest: false };
    let moves = true;
    for (let i = 0; i < frames && moves; i++) moves = stepPeek(t, peek, 1 / 60);
    return { x: t.s.x, peek, moves };
  };

  it('rises in and towards the middle from any corner, and rests there', () => {
    for (const dir of [1, -1] as const)
      for (const y of [0, 1.5]) {
        const { x, peek, moves } = run(dir, y, Infinity, 120);
        expect(x.x).toBeCloseTo(dir * 0.87, 2);
        expect(x.y).toBeCloseTo(y === 0 ? 0.1 : 1.4, 2);
        expect([peek.rest, moves]).toEqual([true, true]);
      }
  });

  it('lies flat again to a fraction of a px, and is done then', () => {
    const { x, moves } = run(1, 0, 0.3, 300);
    expect(moves).toBe(false);
    expect(Math.hypot(x.x - 1, x.y)).toBeLessThan(4e-4);
  });
});
