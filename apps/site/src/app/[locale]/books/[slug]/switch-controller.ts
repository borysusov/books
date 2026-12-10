import type { Box } from '@books/page-curl/frame';
import type { VerticalDrag } from '@books/page-curl/react';
import { BOUNCE, completes, stepSwitch, type Spring } from './switch';

/**
 * A Switch in progress: the cube turns from Book `from` to Book `to` (`to === from`: the bounce at the first or last
 * Book). Once `settled`, the incoming face stays in place of the viewer until the viewer has that Book's pages in.
 * `box`: the Book's box (the viewer's) when the Switch starts; the faces are fitted in it. Never changed in place: a
 * change is a new object, so the Book screen can tell a new cube from the one it shows.
 */
export type Switching = { from: number; to: number; dir: 1 | -1; settled: boolean; box: Box };

const empty = (b: Box) => !(b.w > 0 && b.h > 0);

/**
 * The Switch's rules, with no DOM and no React, as `TurnController` owns a Turn: it takes requests (with the Book's box,
 * measured by the Book screen), vertical drags, frames of time and the viewer's "ready", and tells what to show: the
 * Book the screen is on (`index`), the Book in the viewer (`shown`), the running Switch (`switching`) and the cube's
 * turn in quarter turns (`turn`). The Book screen keeps requestAnimationFrame, the cube's styles, the URL and title,
 * and the listeners.
 *
 * One Switch at a time: while the cube turns, a request back to either of its Books turns it there from where it is;
 * any other request waits for it to settle, and only the last one is kept. Past the first or last Book the cube
 * bounces, except while the incoming Book loads.
 */
export class SwitchController {
  index: number;
  shown: number;
  switching: Switching | null = null;
  /** Under reduced motion the cube jumps: a change settles at once, a bounce does nothing. */
  private reduce = false;
  private readonly count: number;
  private readonly start: number;
  private spring: Spring = { x: 0, v: 0 };
  /** The running spring's target (0: back to `from`, `dir`: on to `to`), or null when nothing moves by itself. */
  private target: number | null = null;
  /** A request made while the cube turned: it runs once the cube settles. */
  private pending: { to: number; box: Box } | null = null;
  /** The cube settled this frame: a queued request runs on the next, once the settled cube is shown. */
  private justSettled = false;
  /** A vertical drag owns the cube from its first move to its release, or is skipped to its release. */
  private dragOwner: 'own' | 'skip' | null = null;
  /** The last box with an area: the one a request measured where nothing was laid out uses (#291). */
  private box: Box = { w: 0, h: 0 };

  constructor({ count, start }: { count: number; start: number }) {
    this.count = count;
    this.start = start;
    this.index = start;
    this.shown = start;
  }

  /** The cube's turn in quarter turns: 0 the current face, ±1 the neighbouring one. */
  get turn(): number {
    return this.switching ? this.spring.x : 0;
  }

  /** The spring is running, or a queued request waits for the next frame: the Book screen keeps sending frames. */
  get moving(): boolean {
    return this.target !== null || this.pending !== null;
  }

  setReduce(reduce: boolean) {
    this.reduce = reduce;
  }

  /** Back on the Book the screen started on, with nothing running (the Shelf shows). */
  reset() {
    this.index = this.start;
    this.shown = this.start;
    this.switching = null;
    this.spring = { x: 0, v: 0 };
    this.target = null;
    this.pending = null;
    this.justSettled = false;
    this.dragOwner = null;
  }

  /** Switch to Book `to` (out of range: bounce), the Book's box as the screen measured it now. */
  request(to: number, box: Box) {
    if (this.dragOwner === 'own' || to === this.index) return;
    const sw = this.switching;
    if (sw && !sw.settled) {
      if (sw.from === sw.to || (to !== sw.from && to !== sw.to)) {
        this.pending = { to, box };
        return;
      }
      // back to either Book of the running Switch, from where the cube is
      this.pending = null;
      this.target = to === sw.to ? sw.dir : 0;
      this.index = to;
      return;
    }
    const from = this.index;
    const dir = to > from ? 1 : -1;
    const fitted = this.fit(box);
    if (to < 0 || to >= this.count) {
      // no bounce while the incoming Book loads: its static face must stay until the viewer has it
      if (sw) return;
      return this.spin({ from, to: from, dir, box: fitted }, { x: 0, v: dir * BOUNCE }, 0);
    }
    this.index = to;
    this.spin({ from, to, dir, box: fitted }, { x: 0, v: 0 }, dir);
  }

  /**
   * Switch to the next (`dir` 1) or previous (-1) Book, counted from the Book the controller is on or heading to, not
   * from the one React last rendered (#351).
   */
  step(dir: 1 | -1, box: Box) {
    this.request(this.index + dir, box);
  }

  /**
   * A vertical drag: the cube follows the finger (a drag of the Book's height is a quarter turn, held back past the
   * first or last Book), and on release completes the Switch or springs back. A drag that starts during a Switch or
   * its loading is skipped to its release, also once the Switch is over.
   */
  drag(d: VerticalDrag, measured: Box) {
    const owner = this.dragOwner ?? (this.switching ? 'skip' : 'own');
    this.dragOwner = d.phase === 'move' ? owner : null;
    if (owner === 'skip') return;
    const box = this.fit(measured);
    // up: the next Book comes up from below; at most a quarter turn, however far the finger goes
    const x = Math.max(-1, Math.min(1, -d.dy / box.h));
    const v = -d.vy / box.h;
    const dir = x < 0 ? -1 : 1;
    const from = this.index;
    const to = from + dir >= 0 && from + dir < this.count ? from + dir : from;
    const done = d.phase === 'release' && to !== from && completes(x, v);
    // under reduced motion no following the finger: an instant change on release
    if (this.reduce) return done ? this.request(to, box) : undefined;
    const sw = { from, to, dir, box } as const;
    const turn = to === from ? x / (3 + Math.abs(x)) : x;
    if (d.phase === 'move') {
      const s = this.switching;
      if (!(s && s.to === to && s.dir === dir)) this.switching = { ...sw, settled: false };
      this.spring = { x: turn, v: 0 };
      return;
    }
    if (done) this.index = to;
    this.spin(sw, { x: turn, v: to === from ? 0 : v }, done ? dir : 0);
  }

  /** A frame: `dt` seconds have passed. */
  tick(dt: number) {
    if (this.justSettled) {
      this.justSettled = false;
      const p = this.pending;
      this.pending = null;
      if (p) this.request(p.to, p.box);
    }
    if (this.target === null || !this.switching) return;
    if (stepSwitch(this.spring, this.target, dt)) this.settle();
  }

  /** The viewer has the incoming Book's pages in: the curl takes over from the cube's static face. */
  ready() {
    if (!this.switching?.settled) return;
    this.switching = null;
    this.spring = { x: 0, v: 0 };
  }

  /** Run the cube on the spring from `s` to `target`; under reduced motion it is there at once. */
  private spin(sw: Omit<Switching, 'settled'>, s: Spring, target: number) {
    this.switching = { ...sw, settled: false };
    this.spring = s;
    this.target = target;
    if (this.reduce) {
      this.spring = { x: target, v: 0 };
      this.settle();
    }
  }

  private settle() {
    const sw = this.switching!;
    const back = this.target === 0;
    this.target = null;
    this.justSettled = this.pending !== null;
    if (back) {
      this.switching = null;
      this.spring = { x: 0, v: 0 };
      return;
    }
    this.switching = { ...sw, settled: true };
    this.shown = sw.to;
  }

  /** The box to fit a Switch's faces in: the one measured, else the last one with an area (#291). */
  private fit(box: Box): Box {
    if (!empty(box)) this.box = box;
    return this.box;
  }
}
