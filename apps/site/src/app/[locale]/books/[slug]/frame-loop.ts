/** What a frame loop needs from the browser; tests pass their own. */
export type Clock = {
  request: (cb: (now: number) => void) => number;
  cancel: (id: number) => void;
  now: () => number;
};

const browser = (): Clock => ({
  request: (cb) => requestAnimationFrame(cb),
  cancel: (id) => cancelAnimationFrame(id),
  now: () => performance.now(),
});

/**
 * The Switch cube's frames: `start(step)` runs `step(seconds since the last frame)` each frame while it returns true,
 * and does nothing while frames already run; `stop` ends them (a Book screen hidden mid-Switch), and a later `start`
 * runs them again.
 */
export function frameLoop(clock: Clock = browser()) {
  let id = 0;
  return {
    start(step: (dt: number) => boolean) {
      if (id) return;
      let last = clock.now();
      // a slow first frame, which draws what moves, must not eat the start of the motion
      let first = 2;
      const frame = (now: number) => {
        id = 0;
        const dt = (now - last) / 1000;
        const more = step(first-- > 0 ? Math.min(dt, 1 / 60) : dt);
        last = now;
        if (more) id = clock.request(frame);
      };
      id = clock.request(frame);
    },
    stop() {
      clock.cancel(id);
      id = 0;
    },
  };
}
