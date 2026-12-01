import { expect, test } from 'vitest';
import { BOUNCE, stepSwitch, type Spring } from './switch';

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
  expect(r.peak).toBeGreaterThan(1.01);
  expect(r.peak).toBeLessThan(1.1);
  expect(r.x).toBe(1);
});

test('the bounce at the first and last Book swings out a little and comes back damped', () => {
  const r = run({ x: 0, v: BOUNCE }, 0);
  expect(r.peak).toBeGreaterThan(0.05);
  expect(r.peak).toBeLessThan(0.2);
  expect(r.low).toBeGreaterThan(-0.02); // the swing back past the rest position is smaller still
  expect(r.t).toBeLessThan(0.8);
  expect(r.x).toBe(0);
});
