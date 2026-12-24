/**
 * True on text that scrolls by itself (a `[data-scrolls]` box with more in it than shows, such as a small End card's):
 * a vertical gesture there is the text's, and neither Turns nor Switches (#439).
 */
export function scrollsText(target: EventTarget | null): boolean {
  const box = (target as Element | null)?.closest?.('[data-scrolls]');
  return !!box && box.scrollHeight > box.clientHeight && getComputedStyle(box).overflowY === 'auto';
}

const WHEEL_IDLE_MS = 150; // a wheel gap this long, before a step, ends a gesture
// during momentum a speed over twice the lowest since it began to fall plus this many px a frame is a new swipe (tail jitter is ~1 px)
const WHEEL_RISE_PX = 4;
const FRAME_MS = 16; // speeds are in px per 16 ms
const WINDOW_MS = 100; // the speed is the distance over this long

/**
 * One wheel / trackpad gesture along one axis: `low` is the lowest speed since it began to fall after the last step
 * (Infinity while a swipe still speeds up past it, #187), `last` the speed before, `recent` the last events' [time, |delta|].
 */
export type WheelGesture = {
  acc: number;
  t: number;
  done: boolean;
  low: number;
  last: number;
  recent: [number, number][];
};

export const wheelGesture = (): WheelGesture => ({
  acc: 0,
  t: -Infinity,
  done: false,
  low: Infinity,
  last: 0,
  recent: [],
});

/**
 * A wheel event's delta along the gesture's axis (CSS px, ms): ±1 once per swipe, when |Σdelta| passes `threshold`;
 * later events, momentum included, give 0. A new swipe starts after an idle gap before the step, on a reversal, or on a
 * clear rise: momentum only decays, and a swipe made during it brings no idle gap (#155), so a speed well above the
 * lowest of the decay is a new swipe. The speed is the distance over the last 100 ms, not one event's delta: on a busy
 * main thread Chromium merges wheel events into one whose delta is their sum, at uneven times (#196).
 * Shared by Turns (deltaX) and Switches (deltaY).
 */
export function wheelStep(w: WheelGesture, d: number, time: number, threshold: number): -1 | 0 | 1 {
  w.recent = w.recent.filter(([t]) => t > time - WINDOW_MS);
  w.recent.push([time, Math.abs(d)]);
  const dist = w.recent.reduce((s, [, x]) => s + x, 0);
  const a = (dist * FRAME_MS) / WINDOW_MS;
  if ((!w.done && time - w.t > WHEEL_IDLE_MS) || d * w.acc < 0) {
    w.acc = 0;
    w.done = false;
  } else if (w.done && a > 2 * w.low + WHEEL_RISE_PX) {
    // the 100 ms speed shows a rise a few events late: the new swipe starts with the distance already in the window
    w.acc = Math.sign(d) * (dist - Math.abs(d));
    w.done = false;
  }
  w.t = time;
  if (a < w.last) w.low = Math.min(w.low, a);
  w.last = a;
  if (w.done) return 0;
  w.acc += d;
  if (Math.abs(w.acc) < threshold) return 0;
  w.done = true;
  w.low = Infinity;
  return w.acc > 0 ? 1 : -1;
}
