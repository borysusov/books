import { expect, test } from 'vitest';
import { frameLoop, type Clock } from './frame-loop';

/** A fake rAF: frames run only when `flush` says so; a cancelled frame never runs. */
const fakeClock = () => {
  let next = 1;
  let time = 0;
  const pending = new Map<number, (now: number) => void>();
  const clock: Clock = {
    request: (cb) => {
      pending.set(next, cb);
      return next++;
    },
    cancel: (id) => void pending.delete(id),
    now: () => time,
  };
  const flush = () => {
    time += 16;
    const due = [...pending.values()];
    pending.clear();
    for (const cb of due) cb(time);
  };
  return { clock, flush, pending };
};

test('runs a frame each frame while the step says more, then stops', () => {
  const { clock, flush } = fakeClock();
  let left = 3;
  const dts: number[] = [];
  const step = (dt: number) => {
    dts.push(dt);
    return --left > 0;
  };
  const loop = frameLoop(clock);
  loop.start(step);
  loop.start(step); // already running: no second loop
  for (let i = 0; i < 5; i++) flush();
  expect(dts).toEqual([0.016, 0.016, 0.016]);
});

test('frames run again after a stop mid-run (a Book screen hidden mid-Switch, then shown again)', () => {
  const { clock, flush, pending } = fakeClock();
  let frames = 0;
  const step = () => {
    frames++;
    return true;
  };
  const loop = frameLoop(clock);
  loop.start(step);
  flush();
  loop.stop(); // the effect cleanup while the cube turns
  expect(pending.size).toBe(0);
  loop.start(step); // the next Switch, back on that screen
  flush();
  flush();
  expect(frames).toBe(3);
});
