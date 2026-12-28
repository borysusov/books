import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { frameLoop } from './frame-loop';

/** Frames run only when `flush` says so; a cancelled frame never runs. */
const pending = new Map<number, () => void>();
let next = 1;
const flush = () => {
  const due = [...pending.values()];
  pending.clear();
  for (const frame of due) frame();
};
beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (frame: () => void) => (pending.set(next, frame), next++));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
});
afterEach(() => {
  pending.clear();
  vi.unstubAllGlobals();
});

test('runs a frame each frame while the step says more, then stops', () => {
  let left = 3;
  const step = vi.fn(() => --left > 0);
  const loop = frameLoop();
  loop.start(step);
  loop.start(step); // already running: no second loop
  for (let i = 0; i < 5; i++) flush();
  expect(step).toHaveBeenCalledTimes(3);
});

test('frames run again after a stop mid-run (a Book screen hidden mid-Switch, then shown again)', () => {
  const step = vi.fn(() => true);
  const loop = frameLoop();
  loop.start(step);
  flush();
  loop.stop(); // the effect cleanup while the cube turns
  expect(pending.size).toBe(0);
  loop.start(step); // the next Switch, back on that screen
  flush();
  flush();
  expect(step).toHaveBeenCalledTimes(3);
});
