import type { Vec2 } from './math';

export type Spring = { x: Vec2; v: Vec2 };

const H = 1 / 2000; // fixed substep, seconds

/** A spring towards `target`, as fast as it can be with no overshoot (critically damped). Semi-implicit Euler, fixed substeps. */
export function stepSpring(s: Spring, target: Vec2, omega: number, dt: number): void {
  const k = omega * omega;
  const c = 2 * omega;
  let left = dt;
  while (left > 0) {
    const h = Math.min(H, left);
    left -= h;
    s.v.x += (-k * (s.x.x - target.x) - c * s.v.x) * h;
    s.v.y += (-k * (s.x.y - target.y) - c * s.v.y) * h;
    s.x.x += s.v.x * h;
    s.x.y += s.v.y * h;
  }
}

/** Settled when both the offset and the velocity are invisible (in page widths and widths/s). */
export function isSettled(s: Spring, target: Vec2, posEps = 2e-6, velEps = 1e-4): boolean {
  return Math.hypot(s.x.x - target.x, s.x.y - target.y) < posEps && Math.hypot(s.v.x, s.v.y) < velEps;
}
