import { describe, expect, test } from 'vitest';
import { BOUNCE, completes, stepSwitch, WHEEL_THRESHOLD, type Spring, cubeFaces, cubePath } from './switch';
import { wheelGesture, wheelStep } from '@books/page-curl/wheel';
import recordings from './wheel-recordings.json';

/** Run the spring at 60 fps until it settles; the peak and the time it took. */
const run = (s: Spring, target: number) => {
  let [t, peak, low] = [0, s.x, s.x];
  while (!stepSwitch(s, target, 1 / 60)) {
    t += 1 / 60;
    [peak, low] = [Math.max(peak, s.x), Math.min(low, s.x)];
    if (t > 5) throw new Error('never settles');
  }
  return { t, peak, low, x: s.x };
};

test('a Switch settles in ~0.3–0.5 s with slight overshoot, exactly on the next face', () => {
  const r = run({ x: 0, v: 0 }, 1);
  expect(r.t).toBeGreaterThan(0.3);
  expect(r.t).toBeLessThan(0.55);
  expect(r.peak).toBeGreaterThan(1.06); // springy: ~8 %, 7° past the face
  expect(r.peak).toBeLessThan(1.1);
  expect(r.x).toBe(1);
});

test('the bounce of a Shelf with one Book swings out a little and comes back damped', () => {
  const r = run({ x: 0, v: BOUNCE }, 0);
  expect(r.peak).toBeGreaterThan(0.05);
  expect(r.peak).toBeLessThan(0.2);
  expect(r.low).toBeGreaterThan(-0.02); // the swing back past the rest position is smaller still
  expect(r.t).toBeLessThan(0.8);
  expect(r.x).toBe(0);
});

test('a release completes the Switch past the threshold or on a flick towards the next face, else springs back', () => {
  expect(completes(0.1, 0)).toBe(false); // a short drag
  expect(completes(0.4, 0)).toBe(true); // past the threshold
  expect(completes(-0.4, 0)).toBe(true); // either way
  expect(completes(0.1, 2)).toBe(true); // a flick
  expect(completes(-0.1, -2)).toBe(true);
  expect(completes(0.4, -2)).toBe(false); // past the threshold, then flicked back
  expect(completes(0.1, -2)).toBe(false);
});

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

test('a short swipe made while the cube still turns Switches again: its distance counts from its first event', () => {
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

describe('cubeFaces', () => {
  const large = { x: 600, y: 300, h: 800 };
  const open = { x: 600, y: 320, h: 500 };
  const scale = (t: string | null) => Number(/scale\(([\d.]+)\)/.exec(t!)![1]);

  test('at rest the face in front has no transform, and the other does not show', () => {
    for (const dir of [1, -1] as const) {
      expect(cubeFaces(0, dir, large, open)).toEqual({ from: 'none', to: null });
      expect(cubeFaces(dir, dir, large, open)).toEqual({ from: null, to: 'none' });
    }
  });

  test('a face shows only while it is turned to the camera, past the end of the turn too', () => {
    const shown = (turn: number) => Object.values(cubeFaces(turn, 1, large, large)).map((t) => t !== null);
    expect(shown(0.05)).toEqual([true, false]);
    expect(shown(0.5)).toEqual([true, true]);
    expect(shown(0.95)).toEqual([false, true]);
    expect(shown(1.05)).toEqual([false, true]);
    expect(shown(-0.05)).toEqual([true, false]);
  });

  test('between two closed Books nothing changes its size or place', () => {
    for (const turn of [0.2, 0.5, 0.8]) {
      const { from, to } = cubeFaces(turn, 1, large, large);
      for (const t of [from, to]) if (t) expect(t).toMatch(/^translate\(600px, 300px\) .* scale\(1\) /);
    }
  });

  test('from a closed Book to an open one both go from the one size to the other as the cube turns', () => {
    const { from, to } = cubeFaces(0.5, 1, large, open);
    expect(from).toMatch(/^translate\(600px, 310px\)/);
    expect(scale(from)).toBeCloseTo(650 / 800);
    expect(scale(to)).toBeCloseTo(650 / 500);
  });
});

describe('cubePath', () => {
  const side = { x: 600, y: 300, h: 800 };
  const angle = (k: Keyframe) => Number(/rotateX\((-?[\d.e-]+)deg\)/.exec(String(k.transform))![1]);

  test('the whole rest of a turn, as the spring makes it, ending flat on the next face', () => {
    const path = cubePath({ x: 0, v: 0 }, 1, false, 1, side, side);
    expect(angle(path.from[0]!)).toBe(0);
    expect(angle(path.to.at(-1)!)).toBe(0);
    expect([path.from[0]!.opacity, path.to[0]!.opacity]).toEqual([1, 0]);
    expect([path.from.at(-1)!.opacity, path.to.at(-1)!.opacity]).toEqual([0, 1]);
    const spring = { x: 0, v: 0 };
    stepSwitch(spring, 1, 0.1);
    expect(angle(path.from[12]!)).toBeCloseTo(spring.x * 90, 1);
    expect(path.duration).toBeCloseTo((path.from.length - 1) * (1000 / 120), 6);
  });

  test('from the middle of a turn, with its speed; hurried, it is there sooner', () => {
    const at = { x: 0.4, v: 5 };
    const path = cubePath(at, 1, false, 1, side, side);
    expect(angle(path.from[0]!)).toBeCloseTo(36);
    expect(at).toEqual({ x: 0.4, v: 5 });
    expect(cubePath(at, 1, true, 1, side, side).duration).toBeLessThan(path.duration * 0.7);
  });
});
