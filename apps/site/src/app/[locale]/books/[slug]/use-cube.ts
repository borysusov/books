import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { frameLoop } from './frame-loop';
import { cubeFaces, cubePath, type Side } from './switch';
import type { SwitchController, Switching } from './switch-controller';

/** A turn the browser has not begun after so long (a face not laid out) goes by the clock, or the cube would never land, ms. */
const BEGINS_WITHIN_MS = 300;

/**
 * The Switch's cube on the screen. The browser turns it by itself, along the whole way of the spring worked out ahead
 * (`cubePath`), so nothing the page does meanwhile holds it up (#426). The controller has the same spring and decides what
 * comes next; it only needs to be told how long the browser's turn has run. `sideOf`: where a Book stands on the cube.
 */
export function useCube(
  ctl: SwitchController,
  switching: Switching | null,
  sideOf: (book: number, switching: Switching) => Side,
) {
  /** Each Book's own face for as long as it is on the cube: painted once, then only moved. */
  const faces = useRef(new Map<number, HTMLElement>());
  /** The Switch whose faces React has drawn, and its two sides. */
  const drawn = useRef<{ switching: Switching; from: Side; to: Side } | null>(null);
  /** The browser's turn of those faces, and how much of it the controller has been told, ms. */
  const running = useRef<{ switching: Switching; turns: Animation[]; reported: number; since: number } | null>(null);
  const [frames] = useState(frameLoop);

  const stop = () => {
    running.current?.turns.forEach((a) => a.cancel());
    running.current = null;
  };
  // a Book screen hidden mid-Switch stops; its next Switch starts the frames again
  useEffect(
    () => () => {
      frames.stop();
      stop();
    },
    [frames],
  );

  /** Shows the drawn faces at `turn`; at rest one lies flat, as a 3D layer facing front is still resampled (#187). */
  const pose = (turn: number) => {
    if (!drawn.current) return;
    const { switching, from, to } = drawn.current;
    stop();
    const at = cubeFaces(turn, switching.dir, from, to);
    for (const [i, el] of faces.current) {
      const transform = i === switching.from ? at.from : i === switching.to ? at.to : null;
      el.style.opacity = transform ? '1' : '0';
      if (transform) el.style.transform = transform;
    }
  };

  /** Hands the rest of the running turn to the browser, from where the controller has it now. */
  const start = () => {
    const [d, course] = [drawn.current, ctl.course];
    if (!d || !course || d.switching !== ctl.switching) return;
    const { from, to, dir } = d.switching;
    const path = cubePath(course.spring, course.target, course.quick, dir, d.from, d.to);
    const before = running.current?.turns ?? [];
    const turns: Animation[] = [];
    for (const [i, el] of faces.current) {
      if (i !== from && i !== to) {
        el.style.opacity = '0';
        continue;
      }
      // with one Book both sides are its one face: the `to` side is the one that shows
      if (i === from) turns.push(el.animate(path.from, { duration: path.duration, fill: 'forwards' }));
      if (i === to) turns.push(el.animate(path.to, { duration: path.duration, fill: 'forwards' }));
    }
    before.forEach((a) => a.cancel());
    running.current = { switching: d.switching, turns, reported: 0, since: performance.now() };
  };

  /** Seconds the browser has turned the cube since last asked; 0 until React has drawn the faces and it has begun. */
  const elapsed = () => {
    const now = running.current;
    if (!now || now.switching !== ctl.switching) return 0;
    const byClock = performance.now() - now.since;
    const begun = now.turns[0]?.startTime;
    if (typeof begun !== 'number' && byClock < BEGINS_WITHIN_MS) return 0;
    const at = typeof begun === 'number' ? Number(document.timeline.currentTime) - begun : byClock;
    const passed = Math.max(0, at - now.reported);
    now.reported += passed;
    return passed / 1000;
  };

  // a new Switch turns once React has drawn its faces, never on the ones of the Switch before
  useLayoutEffect(() => {
    if (!switching) return;
    drawn.current = { switching, from: sideOf(switching.from, switching), to: sideOf(switching.to, switching) };
    if (ctl.moving && ctl.switching === switching) start();
    else pose(switching.settled ? switching.dir : ctl.turn);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the sides are the Switch's own, from where each Book was left
  }, [ctl, switching]);

  return {
    faces,
    /** The running turn has changed (turned round, or hurried): the same faces go on from where they are. */
    redirect: start,
    /** The finger has moved the cube: its faces follow, if React has drawn them. */
    follow() {
      if (ctl.switching === drawn.current?.switching && !ctl.moving) pose(ctl.turn);
    },
    /** Tells the controller the time every frame while it moves, and `onFrame` after each. */
    run(onFrame: () => void) {
      if (!ctl.moving) return;
      frames.start(() => {
        ctl.tick(elapsed());
        const was = drawn.current?.switching;
        const now = ctl.switching;
        // the faces React shows, still the same: flat in the very frame the spring lands (#187)
        const same = !now || (now.from === was?.from && now.to === was.to && now.dir === was.dir);
        if (was && same && !ctl.moving) pose(now ? now.dir : 0);
        onFrame();
        return ctl.moving;
      });
    },
  };
}
