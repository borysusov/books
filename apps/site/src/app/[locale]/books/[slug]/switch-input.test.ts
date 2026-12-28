// One swipe of a wheel or a trackpad Switches once, whatever its momentum.
import { expect, test } from 'vitest';
import { wheelGesture, wheelStep } from '@books/page-curl/wheel';
import { WHEEL_THRESHOLD } from './switch-input';
import recordings from './wheel-recordings.json';

test('a vertical wheel gesture Switches once past the threshold; its momentum is ignored until the wheel goes idle', () => {
  const w = wheelGesture();
  const at = (dy: number, t: number) => wheelStep(w, dy, t, WHEEL_THRESHOLD);
  expect(at(20, 0)).toBe(0);
  expect(at(30, 16)).toBe(1); // down: the next Book
  expect([at(24, 32), at(18, 100), at(10, 240)]).toEqual([0, 0, 0]); // momentum, gaps under the idle time
  expect(at(-50, 500)).toBe(-1); // a new gesture after the wheel went idle: up
});

test('a reversal starts a new gesture at once, within the idle time; momentum the same way stays ignored', () => {
  const w = wheelGesture();
  const at = (dy: number, t: number) => wheelStep(w, dy, t, WHEEL_THRESHOLD);
  expect([at(30, 0), at(30, 16)]).toEqual([0, 1]); // down
  expect([at(40, 32), at(20, 48)]).toEqual([0, 0]); // its momentum
  expect([at(-30, 64), at(-30, 80)]).toEqual([0, -1]); // up, no idle gap: the Switch back
  expect([at(-60, 96), at(-20, 112)]).toEqual([0, 0]); // its momentum
});

test("a second swipe during the first one's momentum Switches again, with no idle gap (#172)", () => {
  const w = wheelGesture();
  let t = 0;
  const swipe = [2, 6, 14, 24, 30, 30, 24];
  const momentum = [20, 16, 13, 13, 14, 10, 8, 6, 5, 4, 3, 3, 2];
  const steps = [...swipe, ...momentum, ...swipe, ...momentum].map((d) => wheelStep(w, d, (t += 16), WHEEL_THRESHOLD));
  expect(steps.filter((s) => s !== 0)).toEqual([1, 1]);
});

test('a long, jittery momentum tail Switches only once', () => {
  const w = wheelGesture();
  let t = 0;
  const tail = Array.from({ length: 150 }, (_, i) => Math.max(0, Math.round(30 * Math.exp(-i / 25)) + ((i % 3) - 1)));
  const steps = [2, 6, 14, 24, 30, ...tail].map((d) => wheelStep(w, d, (t += 16), WHEEL_THRESHOLD));
  expect(steps.filter((s) => s !== 0)).toEqual([1]);
});

test('one fast flick, still speeding up past the threshold, Switches once (#187)', () => {
  const w = wheelGesture();
  let t = 0;
  // as Chrome reported a fast trackpad flick: the finger speeds up after the threshold, then momentum decays
  for (const flick of [
    [2, 6, 15, 30, 75, 100, 75, 50, 30, 20, 10, 5, 2.5],
    [2, 6, 15, 30, 40, 100, 160, 120, 60, 30, 10, 5, 2], // still speeding up two events after the step
  ]) {
    w.t = -Infinity;
    const steps = flick.map((d) => wheelStep(w, d, (t += 50), WHEEL_THRESHOLD));
    expect(steps.filter((s) => s !== 0)).toEqual([1]);
  }
});

test('one fast flick with long momentum Switches once while Chromium merges events on a busy main thread (#196)', () => {
  const w = wheelGesture();
  // a trackpad flick at 120 Hz, then ~2 s of momentum
  const events = [3, 10, 25, 50, 80, 100, 110, ...Array.from({ length: 240 }, (_, i) => 110 * 0.98 ** i)].map(
    (d, i) => ({ d, t: i * 8 }),
  );
  // while a Switch renders, Chromium hands the page one event per frame it gets, its delta the sum of the merged ones
  const merge = (from: number, to: number) => {
    const m = events.slice(from, to);
    events.splice(from, to - from, { d: m.reduce((s, e) => s + e.d, 0), t: m.at(-1)!.t });
  };
  merge(150, 180); // a 240 ms stall, longer than the idle gap
  merge(60, 64);
  merge(20, 26);
  const steps = events.map((e) => wheelStep(w, e.d, e.t, WHEEL_THRESHOLD));
  expect(steps.filter((s) => s !== 0)).toEqual([1]);
});

test("a swipe the same way after the last one's momentum ended Switches again", () => {
  const w = wheelGesture();
  let t = 0;
  const swipe = [2, 6, 14, 24, 30, 30, 24, 16, 10, 6, 3, 1];
  const first = swipe.map((d) => wheelStep(w, d, (t += 16), WHEEL_THRESHOLD));
  t += 1000; // the wheel went idle
  const second = swipe.map((d) => wheelStep(w, d, (t += 16), WHEEL_THRESHOLD));
  expect([...first, ...second].filter((s) => s !== 0)).toEqual([1, 1]);
});

test('a short swipe made while the drum still turns Switches again: its distance counts from its first event', () => {
  const w = wheelGesture();
  const first = [30, 30, 30].map((d, i) => wheelStep(w, d, i * 16, WHEEL_THRESHOLD));
  const second = [30, 30, 30].map((d, i) => wheelStep(w, d, 200 + i * 16, WHEEL_THRESHOLD));
  expect([...first, ...second].filter((s) => s !== 0)).toEqual([1, 1]);
});

// [timeStamp ms, deltaY px] as Brave delivered fast flicks to the page in a production build: the owner's own on a
// MacBook trackpad (`trackpad-`), the rest sent over DevTools; events come merged and at uneven times (#196)
test.each([
  ['trackpad-flick-up-first-1', [-1]], // from the first Book
  ['trackpad-flick-up-first-2', [-1]],
  ['trackpad-flick-up-first-3', [-1]],
  ['flick-up-first', [-1]],
  ['flick-up-second', [-1]],
  ['flick-down-to-last', [1]],
  ['flick-down-last', [1]], // from the last Book
  ['flick-down-last-long', [1]],
  ['slow', [1]],
  ['two-swipes', [1, 1]], // the second during the first one's momentum (#172)
] as const)('a recorded %s Switches %j (#196)', (name, expected) => {
  const w = wheelGesture();
  const steps = recordings[name].map(([t, dy]) => wheelStep(w, dy!, t!, WHEEL_THRESHOLD));
  expect(steps.filter((s) => s !== 0)).toEqual(expected);
});
