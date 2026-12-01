/**
 * The Switch's spring: the cube's turn in quarter turns (0 = the current face, ±1 = the neighbouring one).
 * Underdamped for a slight overshoot; ω and ζ give a settle in ~0.3–0.5 s (docs/plan.md "Apple guidelines").
 */
export type Spring = { x: number; v: number };

const OMEGA = 16; // rad/s
const ZETA = 0.7;
const H = 1 / 1000; // fixed substep, s
/** Starting velocity of the bounce at the first and last Book (quarter turns/s): a ~10° swing out and back. */
export const BOUNCE = 4;

/** Advance by `dt` seconds towards `target`; true (and exactly on `target`) once nothing visible moves any more. */
export function stepSwitch(s: Spring, target: number, dt: number): boolean {
  // a long frame (a background tab, a slow CI machine) must not blow the integration up
  for (let left = Math.min(dt, 0.1); left > 0; left -= H) {
    const h = Math.min(H, left);
    s.v += (-OMEGA * OMEGA * (s.x - target) - 2 * ZETA * OMEGA * s.v) * h;
    s.x += s.v * h;
  }
  if (Math.abs(s.x - target) > 0.005 || Math.abs(s.v) > 0.05) return false;
  s.x = target;
  s.v = 0;
  return true;
}
