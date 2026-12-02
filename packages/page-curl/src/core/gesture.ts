// Gesture state machine and active turns: idle → pressed → dragging → settling → idle.
// Several turns can be in flight at once (a flick while the previous page is still settling).

import type { Params } from './config';
import { anchorAtEdge, axisFromPointer, deformPoint, spineLimit, type Axis, type Spine, type Vec2 } from './math';
import { isSettled, stepSpring, type Spring } from './spring';

export type Target = 'turned' | 'flat';

/** A vertical drag handed to the host: dy is the offset from the press, vy the velocity (CSS px, px/s). */
export type VerticalDrag = { phase: 'move' | 'release' | 'cancel'; dy: number; vy: number };

export type Turn = {
  sheet: number;
  /** 1: started flat and turning to the left; -1: started turned and coming back */
  dir: 1 | -1;
  /** grab point (sheet coords) and the fully turned position of its image */
  g: Vec2;
  gEnd: Vec2;
  /** P, the image of G, with velocity (the spring state) */
  s: Spring;
  target: Target | null;
  axis: Axis | null;
  lift: number;
  /** pointer mapping while held: corrected = image of G under the finger (with perspective) */
  corrected: boolean;
  anchorP: Vec2;
  anchorF: Vec2;
  scale: number;
  /** curl mode: the edge-tracking correction at the anchor (keeps a caught page from jumping) */
  anchorC: Vec2;
  /** radius cap set when the turn is re-anchored at the page edge (keeps that frame identical) */
  rCap: number;
};

type Pointer = {
  id: number;
  state: 'pressed' | 'dragging' | 'vertical';
  downX: number;
  downY: number;
  downT: number;
  x: number;
  y: number;
  turn: Turn | null;
  samples: { t: number; f: Vec2; cx: number; cy: number }[];
  fresh: boolean;
  /** pressed beside the Page (a drag from there still grabs it; a click does nothing) */
  outside: boolean;
  /** pressed where a click Turns forward (the right Page, or the right half of a single Page) */
  forward: boolean;
  /** a Sheet in flight caught by the press: its target and velocity before, restored if the press is a click */
  was: { target: Target | null; v: Vec2 } | null;
  /** the Page's outer edge was grabbed and eases to the finger once the drag starts (#69) */
  catchUp: boolean;
  /** what is left of the catch-up: an offset from the held pose, decaying on a spring, and its time left */
  lag: { s: Spring; left: number } | null;
};

export type Stage = {
  layout: 'single' | 'spread';
  pageH: number;
  nSheets: number;
  /** client px → point on the plane z = h (sheet coordinates) */
  project(cx: number, cy: number, h: number): Vec2;
};

const MIN_R = 1e-4; // keeps the flap off the page plane (no z-fighting) when R → 0
const EDGE_PX = 20; // no Turn starts this close to the screen's left edge (iOS back swipe)
const WHEEL_IDLE_MS = 150; // a wheel gap this long ends a gesture (and its momentum)
// during momentum a |deltaX| over twice the lowest since the Turn plus this many px is a new swipe (tail jitter is ~1 px)
const WHEEL_RISE_PX = 4;
// ω·T for the catch-up spring: (1 + ωT)·e^(−ωT) ≈ 0.7 %, so the last step to exact at T is invisible
const CATCH_UP_OMEGA_T = 7;
const ORIGIN: Vec2 = { x: 0, y: 0 };

export class TurnController {
  turned: boolean[] = [];
  turns: Turn[] = [];
  pointer: Pointer | null = null;
  params: Params;
  stage: Stage;
  /** remembered for scrubbing: the grab point and pull direction of the last pose */
  lastG: Vec2 | null = null;
  lastDir: Vec2 | null = null;
  /** Vertical drags go here; without it they do nothing. */
  onVertical: ((d: VerticalDrag) => void) | undefined;
  private wheelAcc = 0;
  private wheelT = -Infinity;
  private wheelDone = false;
  /** the lowest |deltaX| since the last wheel Turn */
  private wheelLow = Infinity;

  constructor(params: Params, stage: Stage, onVertical?: (d: VerticalDrag) => void) {
    this.params = params;
    this.stage = stage;
    this.onVertical = onVertical;
  }

  reset(nSheets: number, keepIndex = 0): void {
    this.stage.nSheets = nSheets;
    this.turns = [];
    this.pointer = null;
    this.turned = Array.from({ length: nSheets }, (_, j) => j < Math.min(keepIndex, nSheets));
  }

  /** Sheets turned, counting each in-flight Sheet by its Turn's target (a held one by the side it started from). */
  get index(): number {
    let n = 0;
    for (let j = 0; j < this.stage.nSheets; j++) if (this.side(j) === 'L') n++;
    return n;
  }

  get spine(): Spine {
    return { a: { x: 0, y: 0 }, b: { x: 0, y: this.stage.pageH } };
  }

  get animating(): boolean {
    return this.pointer !== null || this.turns.some((t) => t.target !== null);
  }

  private side(j: number): 'L' | 'R' {
    const t = this.turns.find((x) => x.sheet === j);
    if (!t) return this.turned[j] ? 'L' : 'R';
    if (t.target === 'turned') return 'L';
    if (t.target === 'flat') return 'R';
    return t.dir === 1 ? 'R' : 'L';
  }

  private firstRight(): number {
    for (let j = 0; j < this.stage.nSheets; j++) if (this.side(j) === 'R') return j;
    return this.stage.nSheets;
  }

  private lastLeft(): number {
    for (let j = this.stage.nSheets - 1; j >= 0; j--) if (this.side(j) === 'L') return j;
    return -1;
  }

  /** The top flat page on each side, excluding sheets that are in flight (for the under quads). */
  underSheets(): { left: number; right: number } {
    const busy = this.turns.map((t) => t.sheet);
    const lo = busy.length ? Math.min(...busy) : Infinity;
    const hi = busy.length ? Math.max(...busy) : -Infinity;
    let right = this.stage.nSheets;
    for (let j = 0; j < this.stage.nSheets; j++) {
      if (j > hi && !this.turned[j]) {
        right = j;
        break;
      }
      if (!busy.length && !this.turned[j]) {
        right = j;
        break;
      }
    }
    let left = -1;
    for (let j = this.stage.nSheets - 1; j >= 0; j--) {
      if ((busy.length ? j < lo : true) && this.turned[j]) {
        left = j;
        break;
      }
    }
    return { left, right };
  }

  private newTurn(sheet: number, dir: 1 | -1, g: Vec2, gEnd: Vec2, start: Vec2): Turn {
    const t: Turn = {
      sheet,
      dir,
      g,
      gEnd,
      s: { x: { ...start }, v: { x: 0, y: 0 } },
      target: null,
      axis: null,
      lift: 0,
      corrected: false,
      anchorP: { ...start },
      anchorF: { x: 0, y: 0 },
      scale: 1,
      anchorC: { x: 0, y: 0 },
      rCap: Infinity,
    };
    this.turns.push(t);
    return t;
  }

  /** Hold a Turn under the pointer; returns its target and velocity before. */
  private grab(t: Turn, f: Vec2, scale: number): { target: Target | null; v: Vec2 } {
    const was = { target: t.target, v: { ...t.s.v } };
    t.target = null;
    t.corrected = false;
    t.anchorP = { ...t.s.x };
    t.anchorF = f;
    t.scale = scale;
    t.anchorC = scale === 2 ? this.edgeCorrection(t, t.s.x) : { x: 0, y: 0 };
    t.s.v = { x: 0, y: 0 };
    return was;
  }

  down(id: number, cx: number, cy: number, time: number): void {
    if (this.pointer) return;
    const p = this.params;
    const raw = this.stage.project(cx, cy, 0);
    const H = this.stage.pageH;
    const spread = this.stage.layout === 'spread';
    const left = spread ? -1 : 0;
    // a touch in the white margin around the page grabs the nearest point of the page
    const f = { x: Math.min(Math.max(raw.x, left), 1), y: Math.min(Math.max(raw.y, 0), H) };
    const outside = f.x !== raw.x || f.y !== raw.y;
    const edge = f.x > 1 - p.grabZone || f.x < left + p.grabZone;
    const forward = f.x >= (spread ? 0 : 0.5);
    // away from the outer edge the Page is grabbed by that edge, which then eases to the finger (#69)
    const catchUp = !edge && !outside && p.catchUp > 0;
    let turn: Turn | null = null;
    let was: Pointer['was'] = null;
    const frozen = this.turns.find((t) => t.target === null);
    if (cx < EDGE_PX) {
      // leave the left screen edge to the system back swipe
    } else if (frozen) {
      turn = frozen;
      was = this.grab(turn, f, spread || turn.dir === 1 ? 1 : 2);
    } else if (forward) {
      // a drag can start anywhere: right half (right page) turns forward, left half back
      const j = this.firstRight();
      if (j < this.stage.nSheets) {
        const existing = this.turns.find((t) => t.sheet === j);
        if (existing) {
          turn = existing;
          was = this.grab(turn, f, existing.dir === 1 || spread ? 1 : 2);
        } else {
          const g = catchUp ? { x: 1, y: f.y } : f;
          turn = this.newTurn(j, 1, g, { x: -g.x, y: g.y }, g);
          turn.corrected = true;
        }
      }
    } else {
      const j = this.lastLeft();
      if (j >= 0) {
        const existing = this.turns.find((t) => t.sheet === j);
        if (existing) {
          turn = existing;
          was = this.grab(turn, f, spread || existing.dir === 1 ? 1 : 2);
        } else if (spread) {
          // The finger lands on the turned sheet's back: that sheet point is f mirrored across the spine.
          const g = catchUp ? { x: 1, y: f.y } : { x: -f.x, y: f.y };
          const gEnd = { x: -g.x, y: g.y };
          turn = this.newTurn(j, -1, g, gEnd, gEnd);
          turn.corrected = true;
        } else {
          // Single page: the turned page is off-screen. The finger drives the curl itself:
          // P = gEnd + 2·(F − F0) puts the fold (the bisector of G and P) under the finger.
          const g = { x: 1, y: f.y };
          const gEnd = { x: -1, y: f.y };
          turn = this.newTurn(j, -1, g, gEnd, gEnd);
          this.grab(turn, f, 2);
          if (catchUp) {
            // the roll's edge follows the finger 1:1 from where it lies; anchor it so it sits under the finger
            this.computeAxis(turn);
            const a = turn.axis;
            turn.anchorF = { x: a ? a.p0.x + a.r * a.n.x : 0, y: f.y };
          }
        }
      }
    }
    // from the margin the grabbed page point follows the finger's displacement (no jump to the finger)
    if (turn && outside && !was) this.grab(turn, raw, turn.corrected ? 1 : turn.scale);
    const fresh = !!turn && !was;
    this.pointer = {
      id,
      state: 'pressed',
      downX: cx,
      downY: cy,
      downT: time,
      x: cx,
      y: cy,
      turn,
      fresh,
      outside,
      forward,
      was,
      catchUp: catchUp && fresh,
      lag: null,
      samples: [{ t: time, f, cx, cy }],
    };
  }

  move(id: number, cx: number, cy: number, time: number): void {
    const ptr = this.pointer;
    if (!ptr || ptr.id !== id) return;
    ptr.x = cx;
    ptr.y = cy;
    ptr.samples.push({ t: time, f: this.stage.project(cx, cy, 0), cx, cy });
    while (ptr.samples.length > 2 && time - ptr.samples[0]!.t > 100) ptr.samples.shift();
    if (ptr.state === 'pressed') {
      const dx = cx - ptr.downX;
      const dy = cy - ptr.downY;
      // the axis is decided once, here, and stays locked until release
      if (Math.hypot(dx, dy) > this.params.dragThreshold) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          ptr.state = 'dragging';
          if (ptr.catchUp && ptr.turn) {
            const t = ptr.turn;
            const from = t.s.x;
            this.setHeld(t, cx, cy);
            ptr.lag = { s: { x: { x: from.x - t.s.x.x, y: from.y - t.s.x.y }, v: { x: 0, y: 0 } }, left: this.params.catchUp };
            t.s.x = from;
          }
        } else if (!this.onVertical) return this.cancel(id); // vertical and nobody wants it
        else {
          if (ptr.turn) this.settleBack(ptr.turn);
          ptr.turn = null;
          ptr.state = 'vertical';
        }
      }
    }
    if (ptr.state === 'vertical') this.reportVertical(ptr, 'move');
  }

  private reportVertical(ptr: Pointer, phase: VerticalDrag['phase']): void {
    const a = ptr.samples[0]!;
    const b = ptr.samples[ptr.samples.length - 1]!;
    const dt = (b.t - a.t) / 1000;
    this.onVertical?.({ phase, dy: ptr.y - ptr.downY, vy: dt > 0.004 ? (b.cy - a.cy) / dt : 0 });
  }

  /**
   * Horizontal wheel / trackpad swipe (CSS px, ms): one Turn per gesture once |ΣdeltaX| passes the
   * threshold; later events, momentum included, are ignored until the wheel goes idle.
   * Returns whether the event was horizontal (the host should preventDefault it).
   */
  wheel(dx: number, dy: number, time: number): boolean {
    if (Math.abs(dx) <= Math.abs(dy)) return false;
    const w = Math.abs(dx);
    // A new gesture: after an idle gap, a reversal, or a clear rise. Momentum only decays, and a swipe made during it
    // brings no idle gap (#155), so a delta well above the lowest since the Turn is a new swipe.
    if (time - this.wheelT > WHEEL_IDLE_MS || dx * this.wheelAcc < 0 || (this.wheelDone && w > 2 * this.wheelLow + WHEEL_RISE_PX)) {
      this.wheelAcc = 0;
      this.wheelDone = false;
    }
    this.wheelT = time;
    this.wheelLow = Math.min(this.wheelLow, w);
    if (this.wheelDone) return true;
    this.wheelAcc += dx;
    if (Math.abs(this.wheelAcc) >= this.params.wheelThreshold) {
      this.wheelDone = true;
      this.wheelLow = w;
      if (this.wheelAcc > 0) this.next();
      else this.prev();
    }
    return true;
  }

  private velocity(ptr: Pointer): Vec2 {
    const a = ptr.samples[0]!;
    const b = ptr.samples[ptr.samples.length - 1]!;
    const dt = (b.t - a.t) / 1000;
    if (dt <= 0.004) return { x: 0, y: 0 };
    return { x: (b.f.x - a.f.x) / dt, y: (b.f.y - a.f.y) / dt };
  }

  /** Release rule: a flick wins; otherwise the progress of the pose decides. */
  decide(t: Turn, vf: Vec2): Target {
    const p = this.params;
    if (vf.x < -p.flickVelocity) return 'turned';
    if (vf.x > p.flickVelocity) return 'flat';
    const P = t.s.x;
    if (t.dir === 1) {
      const stageLeft = this.stage.layout === 'spread' ? -1 : 0;
      const span = t.g.x - Math.max(t.gEnd.x, stageLeft);
      return span > 0 && (t.g.x - P.x) / span > p.completeAt ? 'turned' : 'flat';
    }
    const span = t.g.x - t.gEnd.x;
    return span > 0 && (P.x - t.gEnd.x) / span > p.completeAt ? 'flat' : 'turned';
  }

  up(id: number, cx: number, cy: number, time: number): void {
    const ptr = this.pointer;
    if (!ptr || ptr.id !== id) return;
    this.move(id, cx, cy, time);
    if (this.pointer !== ptr) return;
    this.pointer = null;
    if (ptr.state === 'vertical') return this.reportVertical(ptr, 'release');
    const t = ptr.turn;
    if (!t) return;
    const tap = ptr.state === 'pressed' && time - ptr.downT < 350;
    // the pose follows the pointer only once a frame; on slow frames that pose is behind the release point
    if (ptr.state === 'dragging') this.hold(ptr, t, cx, cy);
    const vf = this.velocity(ptr);
    if (tap) {
      // A click on the Page Turns like ‹ ›: forward on the right, back on the left; beside the Page it does nothing.
      // A Sheet in flight caught by the press goes on as before, so quick clicks chain instead of stopping it.
      if (ptr.was) {
        t.target = ptr.was.target;
        t.s.v = ptr.was.v;
      } else if (ptr.outside) this.settleBack(t);
      if (!ptr.outside) {
        if (ptr.forward) this.next();
        else this.prev();
      }
    } else if (this.params.freeze) {
      t.target = null;
      t.s.v = { x: 0, y: 0 };
    } else {
      t.s.v = { x: vf.x * t.scale, y: vf.y * t.scale };
      this.settleTo(t, this.decide(t, vf));
    }
    this.remember(t);
  }

  cancel(id: number): void {
    const ptr = this.pointer;
    if (!ptr || ptr.id !== id) return;
    this.pointer = null;
    if (ptr.state === 'vertical') this.reportVertical(ptr, 'cancel');
    if (ptr.turn) this.settleBack(ptr.turn);
  }

  /** Back to where the Turn started. */
  private settleBack(t: Turn): void {
    t.s.v = { x: 0, y: 0 };
    this.settleTo(t, t.dir === 1 ? 'flat' : 'turned');
  }

  private remember(t: Turn): void {
    const dx = t.s.x.x - t.g.x;
    const dy = t.s.x.y - t.g.y;
    const l = Math.hypot(dx, dy);
    if (t.dir === 1 && l > 1e-4) {
      this.lastG = { ...t.g };
      this.lastDir = { x: dx / l, y: dy / l };
    }
  }

  next(y = 0.5): void {
    const j = this.firstRight();
    if (j >= this.stage.nSheets) return;
    const t = this.turns.find((x) => x.sheet === j);
    if (t) t.target = 'turned';
    else {
      const g = { x: 1, y: y * this.stage.pageH };
      this.newTurn(j, 1, g, { x: -1, y: g.y }, g).target = 'turned';
    }
  }

  prev(y = 0.5): void {
    const j = this.lastLeft();
    if (j < 0) return;
    const t = this.turns.find((x) => x.sheet === j);
    if (t) this.settleTo(t, 'flat');
    else {
      const g = { x: 1, y: y * this.stage.pageH };
      const gEnd = { x: -1, y: g.y };
      this.newTurn(j, -1, g, gEnd, gEnd).target = 'flat';
    }
  }

  /** Freeze-and-scrub: hold a pose at progress u along the remembered pull direction. */
  scrub(u: number): void {
    let t = this.turns.find((x) => x.target === null && (!this.pointer || this.pointer.turn !== x));
    if (!t) t = this.turns.find((x) => x.target !== null && x.dir === 1);
    if (!t) {
      const j = this.firstRight();
      if (j >= this.stage.nSheets) return;
      const g = this.lastG ?? { x: 1, y: 0.5 * this.stage.pageH };
      t = this.newTurn(j, 1, { ...g }, { x: -g.x, y: g.y }, g);
    }
    t.target = null;
    t.s.v = { x: 0, y: 0 };
    const dx = t.s.x.x - t.g.x;
    const dy = t.s.x.y - t.g.y;
    const l = Math.hypot(dx, dy);
    const dirv = l > 1e-4 ? { x: dx / l, y: dy / l } : (this.lastDir ?? { x: -1, y: 0 });
    const lMax = Math.max(0, spineLimit(t.g, { x: -dirv.x, y: -dirv.y }, this.spine));
    t.s.x = { x: t.g.x + dirv.x * u * lMax, y: t.g.y + dirv.y * u * lMax };
    if (u === 0) t.s.x = { x: t.g.x + dirv.x * 1e-6, y: t.g.y + dirv.y * 1e-6 };
    this.computeAxis(t);
  }

  /** Progress of the held/frozen pose, 0..1, for the scrub slider. */
  progress(): number | null {
    const t = this.turns[this.turns.length - 1];
    return t ? this.turnedPart(t) : null;
  }

  /** How far a Sheet is over, 0 (flat on the right) to 1 (flat on the left); 0.5 is about upright. */
  private turnedPart(t: Turn): number {
    if (!t.axis) return 0;
    const lMax = spineLimit(t.g, t.axis.n, this.spine);
    return lMax > 0 ? Math.min(1, t.axis.l / lMax) : 0;
  }

  /**
   * The Sheets in flight, bottom to top. On the right the lower Sheet lies on top, on the left the higher one, and a
   * Sheet past the spine is over every Sheet still on the right. Ordering by Sheet alone drew a Sheet turned during
   * another's landing under it (#155).
   */
  drawOrder(): Turn[] {
    const over = (t: Turn) => this.turnedPart(t) >= 0.5;
    return [...this.turns].sort((a, b) => Number(over(a)) - Number(over(b)) || (over(a) ? a.sheet - b.sheet : b.sheet - a.sheet));
  }

  unfreeze(): void {
    for (const t of this.turns) if (t.target === null && this.pointer?.turn !== t) this.settleTo(t, this.decide(t, { x: 0, y: 0 }));
  }

  /**
   * Start settling. A page heading back to flat is re-anchored at its far edge first (same pose this
   * frame), so paper beyond the grab point unrolls instead of staying creased until the last frame.
   * It moves straight back along the fold's normal: velocity across it would turn the fold on the way, and paper
   * would end up beyond the new anchor again, a curled corner until the last frame snaps it flat (#159, #71).
   */
  settleTo(t: Turn, target: Target): void {
    t.target = target;
    if (target !== 'flat') return;
    this.computeAxis(t);
    if (!t.axis) return;
    const { n } = t.axis;
    const vn = t.s.v.x * n.x + t.s.v.y * n.y;
    t.s.v = { x: vn * n.x, y: vn * n.y };
    const re = anchorAtEdge(t.g, t.axis, 1, this.stage.pageH);
    if (!re) return;
    t.rCap = t.axis.r;
    t.g = re.g;
    t.gEnd = { x: -re.g.x, y: re.g.y };
    t.s.x = re.p;
    this.computeAxis(t);
  }

  private rp() {
    const p = this.params;
    return { k: p.k, rMin: p.rMin, rMax: p.rMax, rSoft: p.rSoft };
  }

  computeAxis(t: Turn): void {
    t.axis = axisFromPointer(t.g, t.s.x, this.rp(), this.spine, MIN_R, t.rCap);
    if (t.axis) {
      const lMax = spineLimit(t.g, t.axis.n, this.spine);
      t.lift = Math.sin(Math.PI * Math.min(1, Math.max(0, t.axis.l / lMax)));
    } else t.lift = 0;
  }

  /** Advance one frame. dt in real seconds. */
  tick(dt: number): void {
    const p = this.params;
    const ptr = this.pointer;
    const sdt = dt * p.timeScale;
    // a caught-up grab keeps the Page flat until the drag starts
    if (ptr?.turn && !(ptr.catchUp && ptr.state === 'pressed')) {
      if (ptr.lag) {
        ptr.lag.left -= sdt;
        if (ptr.lag.left <= 1e-6) ptr.lag = null; // 1e-6: frame times summing to catchUp end it
        else stepSpring(ptr.lag.s, ORIGIN, CATCH_UP_OMEGA_T / p.catchUp, 1, sdt);
      }
      let cx = ptr.x;
      let cy = ptr.y;
      const a = ptr.samples[0]!;
      const b = ptr.samples[ptr.samples.length - 1]!;
      if (p.predictMs > 0 && b.t > a.t) {
        const k = p.predictMs / (b.t - a.t);
        cx += (b.cx - a.cx) * k;
        cy += (b.cy - a.cy) * k;
      }
      this.hold(ptr, ptr.turn, cx, cy);
    }
    for (const t of [...this.turns]) {
      if (t.target) {
        const goal = t.target === 'turned' ? t.gEnd : t.g;
        stepSpring(t.s, goal, p.omega, p.zeta, sdt);
        if (isSettled(t.s, goal)) {
          this.turns.splice(this.turns.indexOf(t), 1);
          this.turned[t.sheet] = t.target === 'turned';
          continue;
        }
      }
      this.computeAxis(t);
    }
  }

  /**
   * Curl mode (single-page back turn): the visible edge of the roll, P0 + R·n, follows the finger 1:1.
   * For L ≥ πR that edge sits (π/2 − 1)·R before the bisector of G and P, so P gets 2·(π/2 − 1)·R·n.
   */
  private edgeCorrection(t: Turn, P: Vec2): Vec2 {
    const a = axisFromPointer(t.g, P, this.rp(), this.spine, MIN_R, t.rCap);
    if (!a) return { x: 0, y: 0 };
    const k = 2 * (Math.PI / 2 - 1) * a.r;
    return { x: k * a.n.x, y: k * a.n.y };
  }

  /** Held pose plus what is left of the catch-up. */
  private hold(ptr: Pointer, t: Turn, cx: number, cy: number): void {
    this.setHeld(t, cx, cy);
    if (ptr.lag) t.s.x = { x: t.s.x.x + ptr.lag.s.x.x, y: t.s.x.y + ptr.lag.s.x.y };
  }

  /** Held pose from the finger (client px). */
  private setHeld(t: Turn, cx: number, cy: number): void {
    if (!t.corrected) {
      const f = this.stage.project(cx, cy, 0);
      const base = {
        x: t.anchorP.x - t.anchorC.x + t.scale * (f.x - t.anchorF.x),
        y: t.anchorP.y - t.anchorC.y + t.scale * (f.y - t.anchorF.y),
      };
      t.s.x = this.steady(t, base);
      if (t.scale === 2) {
        for (let i = 0; i < 5; i++) {
          const c = this.edgeCorrection(t, t.s.x);
          t.s.x = this.steady(t, { x: base.x + c.x, y: base.y + c.y });
        }
      }
      return;
    }
    // Perspective: the image of G is lifted, so put it on the finger's ray at its own height.
    let h = 0;
    for (let i = 0; i < 6; i++) {
      const P = this.stage.project(cx, cy, h);
      t.s.x = P;
      const a = axisFromPointer(t.g, P, this.rp(), this.spine, MIN_R, t.rCap);
      if (!a) break;
      const nh = deformPoint(t.g, a).z;
      if (Math.abs(nh - h) < 1e-7) break;
      h = nh;
    }
    t.s.x = this.steady(t, t.s.x);
  }

  /**
   * A held pose with the fold's tilt damped while the pull is short: its vertical part counts as dx / w of itself,
   * w growing from 0 at a corner to the edge zone (grabZone) at the middle of the edge. From the middle a finger
   * moved up and down near where it grabbed no longer swings the fold to fold the top, then the bottom corner over
   * (#159); a corner pulls as before, and a pull longer than the edge zone (every catch-up, #69) follows exactly.
   */
  private steady(t: Turn, P: Vec2): Vec2 {
    const H = this.stage.pageH;
    const w = (this.params.grabZone * Math.max(0, Math.min(t.g.y, H - t.g.y))) / (H / 2);
    const dx = Math.abs(P.x - t.g.x);
    return dx < w ? { x: P.x, y: t.g.y + ((P.y - t.g.y) * dx) / w } : P;
  }
}
