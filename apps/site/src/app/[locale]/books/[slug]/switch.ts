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

/** Starting values, tuned by feel: past this much of a quarter turn a release completes; a flick, in quarter turns/s. */
const COMPLETE_AT = 0.3;
const FLICK = 0.5;

/**
 * Release rule for a drag `x` quarter turns from the current face, moving at `v` quarter turns/s: a flick towards the
 * next face completes the Switch, a flick back springs back, otherwise past the threshold completes.
 */
export function completes(x: number, v: number): boolean {
  const toward = Math.sign(x) * v;
  return toward > FLICK || (Math.abs(x) > COMPLETE_AT && toward >= -FLICK);
}

const WHEEL_THRESHOLD = 40; // CSS px, as for a horizontal wheel Turn
const WHEEL_IDLE_MS = 150; // a wheel gap this long ends a gesture (and its momentum)

export type Wheel = { acc: number; t: number; done: boolean };

/**
 * A wheel / trackpad event (CSS px, ms): ±1 (down: the next Book) once per mostly vertical gesture, when |ΣdeltaY|
 * passes the threshold; later events, momentum included, give 0 until the wheel goes idle. Momentum never reverses, so
 * an event the other way starts a new gesture at once.
 */
export function wheelSwitch(w: Wheel, dx: number, dy: number, time: number): -1 | 0 | 1 {
  if (Math.abs(dy) <= Math.abs(dx)) return 0;
  if (time - w.t > WHEEL_IDLE_MS || dy * w.acc < 0) Object.assign(w, { acc: 0, done: false });
  w.t = time;
  if (w.done) return 0;
  w.acc += dy;
  if (Math.abs(w.acc) < WHEEL_THRESHOLD) return 0;
  w.done = true;
  return w.acc > 0 ? 1 : -1;
}
