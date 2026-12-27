// A corner that lifts a little by itself or under the mouse, and lies down again (#477, #478). It is no Turn.

import { isSettled, stepSpring } from './spring';
import { isSpread, type Stage } from './stage';
import type { Corner, Lift, Peek, Turn } from './turn';

/** The corner under the mouse (#478). */
export const HOVER: Lift = { dx: 0.13, dy: 0.1, up: 13, down: 12 };

const NEAR = 0.8; // how far out on a Page the mouse lifts its corner (page widths)

/** The corner the mouse at (cx, cy) lifts: the nearest one, near a Page's outer edge. */
export function cornerAt(stage: Stage, cx: number, cy: number): Corner | null {
  const { x, y } = stage.project(cx, cy, 0);
  const H = stage.pageH;
  // one Page shown: the turned ones lie off the screen
  const out = isSpread(stage) ? Math.abs(x) : x;
  if (out < NEAR || out > 1 || y < 0 || y > H) return null;
  return { dir: x > 0 ? 1 : -1, top: y > H / 2 };
}

export function letDown(peek: Peek): void {
  peek.left = 0;
  peek.rest = false;
}

/** A lifted corner's frame; false once it lies flat again. */
export function stepPeek(t: Turn, peek: Peek, dt: number): boolean {
  const flat = t.dir === 1 ? t.g : t.gEnd;
  const up = peek.left > 0;
  const goal = up
    ? { x: t.dir * (1 - peek.how.dx), y: Math.abs(flat.y - peek.how.dy) } // towards the middle from either end
    : flat;
  stepSpring(t.s, goal, up ? peek.how.up : peek.how.down, 1, dt);
  peek.left -= dt;
  // a fraction of a px from its goal, and slower than an eye sees
  const there = isSettled(t.s, goal, 4e-4, 4e-3);
  peek.rest = there && peek.left === Infinity;
  return up || !there;
}
