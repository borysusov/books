const WHEEL_IDLE_MS = 150; // a wheel gap this long ends a gesture (and its momentum)
// during momentum a |delta| over twice the lowest since the step plus this many px is a new swipe (tail jitter is ~1 px)
const WHEEL_RISE_PX = 4;

/** One wheel / trackpad gesture along one axis; `low` is the lowest |delta| after the last step. */
export type WheelGesture = { acc: number; t: number; done: boolean; low: number };

/**
 * A wheel event's delta along the gesture's axis (CSS px, ms): ±1 once per swipe, when |Σdelta| passes `threshold`;
 * later events, momentum included, give 0. A new swipe starts after an idle gap, on a reversal, or on a clear rise:
 * momentum only decays, and a swipe made during it brings no idle gap (#155), so a delta well above the lowest since
 * the step is a new swipe. Shared by Turns (deltaX) and Switches (deltaY).
 */
export function wheelStep(w: WheelGesture, d: number, time: number, threshold: number): -1 | 0 | 1 {
  const a = Math.abs(d);
  if (time - w.t > WHEEL_IDLE_MS || d * w.acc < 0 || (w.done && a > 2 * w.low + WHEEL_RISE_PX)) {
    w.acc = 0;
    w.done = false;
  }
  w.t = time;
  w.low = Math.min(w.low, a);
  if (w.done) return 0;
  w.acc += d;
  if (Math.abs(w.acc) < threshold) return 0;
  w.done = true;
  // the lowest from the next event on: a swipe still speeding up past the threshold is not a new one (#187)
  w.low = Infinity;
  return w.acc > 0 ? 1 : -1;
}
