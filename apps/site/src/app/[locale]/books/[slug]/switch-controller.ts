import type { Box } from '@books/page-curl/frame';
import type { VerticalDrag } from '@books/page-curl/react';
import { BOUNCE, completes, neighbour, stepSwitch, type Spring } from './switch';

/**
 * A Switch in progress: the cube turns from Book `from` to Book `to`, the way `dir` says (1: the next Book comes up from
 * below), which the two Books alone don't tell: the Shelf goes round (#406). `to === from`: the bounce of a Shelf with
 * one Book. Once `settled`, the incoming face stays in place of the viewer until the viewer has that Book's pages in.
 * `box`: the Book's box (the viewer's) when the Switch starts; the faces are fitted in it. Never changed in place: a
 * change is a new object, so the Book screen can tell a new cube from the one it shows.
 */
export type Switching = { from: number; to: number; dir: 1 | -1; settled: boolean; box: Box };

/** The most speed a Switch takes over from the one before it, quarter turns/s. */
const CARRY = 6;

const empty = (b: Box) => !(b.w > 0 && b.h > 0);

/**
 * The Switch's rules, with no DOM and no React, as `TurnController` owns a Turn: it takes requests (with the Book's box,
 * measured by the Book screen), vertical drags, frames of time and the viewer's "ready", and tells what to show: the
 * Book the screen is on (`index`), the Book in the viewer (`shown`), the running Switch (`switching`) and the cube's
 * turn in quarter turns (`turn`). The Book screen keeps requestAnimationFrame, the cube's styles, the URL and title,
 * and the listeners.
 *
 * Endless (#406): after the last Book comes the first, and before the first the last. With one Book the cube bounces.
 *
 * One Switch at a time: while the cube turns, a request for either of its Books turns it there from where it is, a step
 * only when that is the way it goes. A step further hurries it, and the cube turns on with no stop between. However many
 * steps come meanwhile, one turn follows, straight to the Book they lead to, one Book each: nothing is played back after
 * the last press. A step back takes one away, and a request for the Book the cube already turns to all of them (#432).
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
  /** Where the cube turns on to after the running Switch, asked for meanwhile. */
  private waiting: { to: number; dir: 1 | -1 | null; box: Box } | null = null;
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

  /** The spring is running: the Book screen keeps sending frames. */
  get moving(): boolean {
    return this.target !== null;
  }

  /** What the running turn is until something new is asked: its spring, now, where it goes, and whether it hurries. */
  get course(): { spring: Spring; target: number; quick: boolean } | null {
    return this.target === null ? null : { spring: { ...this.spring }, target: this.target, quick: !!this.waiting };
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
    this.waiting = null;
    this.dragOwner = null;
  }

  /**
   * Switch to Book `to` (a Book dot), turning the way it lies on the Shelf. `box`: the Book's, as measured now.
   * The Book the controller is on or heading to: nothing new to turn, and no waiting request may take it further (#432).
   */
  request(to: number, box: Box) {
    if (to === this.index) this.waiting = null;
    else this.go(to, null, box);
  }

  /**
   * Switch to the next (`dir` 1) or previous (-1) Book, counted from the Book the controller is on or heading to, not
   * from the one React last rendered (#351). The cube turns that way, also from the last Book to the first; with one
   * Book it bounces.
   */
  step(dir: 1 | -1, box: Box) {
    const last = this.waiting;
    if (last) {
      const to = neighbour(last.to, dir, this.count);
      this.waiting = to === this.index ? null : { to, dir: last.dir ?? dir, box };
      return;
    }
    this.go(neighbour(this.index, dir, this.count), dir, box);
  }

  /** Switch to Book `to`, the cube turning `dir`; null: whichever way `to` lies, or the running cube brings it. */
  private go(to: number, dir: 1 | -1 | null, box: Box, s: Spring = { x: 0, v: 0 }) {
    if (this.dragOwner === 'own') return;
    const sw = this.switching;
    if (sw && !sw.settled) {
      const way = this.wayTo(to, sw);
      if (way === null || (dir !== null && dir !== way)) {
        this.waiting = { to, dir, box };
        return;
      }
      // back to either Book of the running Switch, from where the cube is
      this.waiting = null;
      this.target = to === sw.to ? sw.dir : 0;
      this.index = to;
      return;
    }
    const from = this.index;
    const turn = dir ?? (to > from ? 1 : -1);
    const next = { from, to, dir: turn, box: this.fit(box) } as const;
    if (to === from) return this.spin(next, { x: 0, v: turn * BOUNCE }, 0);
    this.index = to;
    // on from a Switch that hurried here: with its way past this Book, and its speed
    this.spin(next, { x: Math.max(0, s.x * turn) * turn, v: Math.min(Math.max(0, s.v * turn), CARRY) * turn }, turn);
  }

  /** The way the running cube turns to get to `to`, if that is one of its two Books and not the one it heads to. */
  private wayTo(to: number, sw: Switching): number | null {
    if (to === this.index) return null;
    if (to === sw.to) return sw.dir;
    return to === sw.from ? -sw.dir : null;
  }

  /**
   * A vertical drag: the cube follows the finger (a drag of the Book's height is a quarter turn, held back when
   * there is only one Book), and on release completes the Switch or springs back. A drag that starts during a Switch or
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
    const to = neighbour(from, dir, this.count);
    const done = d.phase === 'release' && to !== from && completes(x, v);
    // under reduced motion no following the finger: an instant change on release
    if (this.reduce) return done ? this.go(to, dir, box) : undefined;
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
    if (this.target === null || !this.switching) return;
    const next = this.waiting;
    const before = this.spring.x - this.target;
    const there = stepSwitch(this.spring, this.target, dt, !!next);
    const past = this.spring.x - this.target;
    // asked for in the overshoot, the way the cube goes: it turns on from there, not back to the face first
    const heading = this.target || -this.switching.dir;
    const on = !!next && past * heading > 0 && (next.dir ?? Math.sign(next.to - this.index)) === heading;
    if (next && (there || on || before * past < 0)) {
      this.waiting = null;
      this.switching = null;
      this.go(next.to, next.dir, next.box, { x: past, v: this.spring.v });
    } else if (there) this.settle();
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
    if (back && sw.from !== this.shown) {
      // back on a Book it only passed: the viewer has yet to get it
      const dir = sw.dir === 1 ? -1 : 1;
      this.switching = { ...sw, from: sw.to, to: sw.from, dir, settled: true };
      this.spring = { x: dir, v: 0 };
      this.shown = sw.from;
      return;
    }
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
