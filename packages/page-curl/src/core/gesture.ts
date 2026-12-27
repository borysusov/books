// Gesture state machine and active turns: idle → pressed → dragging → settling → idle.
// Several turns can be in flight at once (a flick while the previous page is still settling).

import { ONE_PAGE, type Params } from './config';
import type { Closed } from './frame';
import {
  anchorAtEdge,
  axisFromPointer,
  boardAngle,
  deformPoint,
  spineLimit,
  type Axis,
  type Spine,
  type Vec2,
} from './math';
import { edgeTilt, tipFold } from './pull';
import { isSettled, stepSpring, type Spring } from './spring';
import { wheelGesture, wheelStep } from './wheel';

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
  /** a held Board (`isBoard`): the finger's px across and how far over the Board was when grabbed, and how far the finger is then from its grab point; `caught` in flight (`caughtOff`) */
  board: { cx: number; part: number; off: number; caught: boolean };
  /** radius cap set when the turn is re-anchored at the page edge (keeps that frame identical) */
  rCap: number;
  /** A corner that only lifts and lies down again (`lift`, `hover`): no Turn to anybody, until something takes the Sheet over. */
  peek: Peek | null;
};

/**
 * How a finger holds a Page where one Page is shown (#506): its height when it took the Page, how far right of it the Page
 * then was, the tilt the Page had, its tilt now, and for a Page held by its tip, where the tip was.
 */
type Held = { y: number; off: number; lean: number; tilt: number | null; tipFrom: Vec2 | null };

/** A corner of the open Book: the right (1) or the left (-1) Page's, the upper or the lower one. */
export type Corner = { dir: 1 | -1; top: boolean };
/** How a corner lifts: how far in and up (page widths), and its spring's speed there and back. */
export type Lift = { dx: number; dy: number; up: number; down: number };
type Peek = {
  how: Lift;
  corner: Corner;
  /** Seconds it is held up for, from its start; Infinity: until it is let down. */
  left: number;
  /** Held up and at rest: nothing moves. */
  rest: boolean;
};

/** The corner under the mouse (#478). */
const HOVER: Lift = { dx: 0.13, dy: 0.1, up: 13, down: 12 };

type Pointer = {
  id: number;
  state: 'pressed' | 'dragging' | 'vertical';
  downX: number;
  downY: number;
  downT: number;
  x: number;
  y: number;
  turn: Turn | null;
  samples: { t: number; cx: number; cy: number }[];
  fresh: boolean;
  /** pressed beside the Page (a drag from there still grabs it; a click does nothing) */
  outside: boolean;
  /** pressed where a click Turns forward (the right Page, or the right half of a single Page) */
  forward: boolean;
  /** a Sheet in flight caught by the press: its target and velocity before, restored if the press is a click or a vertical drag */
  was: { target: Target | null; v: Vec2 } | null;
  /** the Page's outer edge was grabbed and eases to the finger once the drag starts (#69) */
  catchUp: boolean;
  /** pressed by a corner whose tip a drag takes (one Page shown) */
  tip: boolean;
  /** one Page shown: set once the finger has the Page (`take`) */
  held: Held | null;
  /** what is left of the catch-up: an offset from the held pose (for a tip, the share of its way), decaying on a spring, and its time left */
  lag: { s: Spring; left: number } | null;
  /** pressed on a Sheet that may not Turn yet (`mayTurn`): a click, or a drag that would Turn it, asks for it */
  waits: boolean;
};

export type Stage = {
  layout: 'single' | 'spread';
  pageH: number;
  nSheets: number;
  /** the first Sheet that Turns: those before it lie turned for good (a phone shows no Cover); 0 without it */
  first?: number;
  /** the Cover's Board past the Page above and below (page widths): Sheet 0 is [0, coverW] × [−board, pageH + board] */
  board?: number;
  /** the Cover's width from the spine (page widths, `coverWidth`): with it, Sheet 0 Turns as a stiff board */
  coverW?: number;
  /** The last Sheet is the back Board: stiff as the Cover, the End card on its front and the Back cover on its back (#425). */
  back?: boolean;
  /** the Back cover's width from the spine (page widths, `coverWidth`); 1 + board without it */
  backW?: number;
  /** client px → point on the plane z = h (sheet coordinates), with the Book closed so far: as it is, unless given (#426) */
  project(cx: number, cy: number, h: number, closed?: Closed): Vec2;
};

const MIN_R = 1e-4; // keeps the flap off the page plane (no z-fighting) when R → 0
const EDGE_PX = 20; // no Turn starts this close to the screen's left edge (iOS back swipe)
// ω·T for the catch-up spring: (1 + ωT)·e^(−ωT) ≈ 0.7 %, so the last step to exact at T is invisible
const CATCH_UP_OMEGA_T = 7;
const NEAR = 0.8; // how far out on a Page the mouse lifts its corner (page widths)
const SLIVER = 0.01; // what is left on the screen of a Sheet as good as off it (page widths)
const ORIGIN: Vec2 = { x: 0, y: 0 };

export class TurnController {
  turned: boolean[] = [];
  turns: Turn[] = [];
  pointer: Pointer | null = null;
  params: Params;
  stage: Stage;
  /** Vertical drags go here; without it they do nothing. */
  onVertical: ((d: VerticalDrag) => void) | undefined;
  /**
   * Asked before a new Turn of Sheet `sheet`; false: not now, and the one who said so makes it later. Not for a `press`,
   * which may yet become a Switch, or nothing: it asks for no Turn (#474).
   */
  mayTurn: ((sheet: number, dir: 1 | -1, press?: boolean) => boolean) | undefined;
  /** Asked before a corner of Sheet `sheet` lifts: false while what lies under it is not in. */
  mayLift: ((sheet: number) => boolean) | undefined;
  /** A drag takes hold of a Page: the Visitor pulls it. */
  onPull: (() => void) | undefined;
  /** Where the mouse is, held up: a corner there lifts once nothing else moves, also when the Book moved under it. */
  private hovered: { cx: number; cy: number } | null = null;
  /** The sideways wheel swipe; the viewer gives the page's one (`turnSwipe`). */
  swipe = wheelGesture();

  constructor(params: Params, stage: Stage, onVertical?: (d: VerticalDrag) => void) {
    this.params = params;
    this.stage = stage;
    this.onVertical = onVertical;
  }

  reset(nSheets: number, keepIndex = 0): void {
    this.stage.nSheets = nSheets;
    if (this.pointer) this.cancel(this.pointer.id); // the host hears the end of a vertical drag
    this.turns = [];
    this.hovered = null;
    this.turned = Array.from({ length: nSheets }, (_, j) => j < Math.min(keepIndex, nSheets));
  }

  /** Sheets turned, counting each in-flight Sheet by its Turn's target (a held one by the side it started from). */
  get index(): number {
    let n = 0;
    for (let j = 0; j < this.stage.nSheets; j++) if (this.side(j) === 'L') n++;
    return n;
  }

  /** The first Sheet that Turns, and so the fewest Sheets turned. */
  get least(): number {
    return this.stage.first ?? 0;
  }

  get spine(): Spine {
    return { a: { x: 0, y: 0 }, b: { x: 0, y: this.stage.pageH } };
  }

  get animating(): boolean {
    return this.pointer !== null || this.turns.some((t) => t.target !== null && !t.peek?.rest);
  }

  /** Sheet j Turns as a stiff board: the Cover, or the back Board. */
  private isBoard(j: number): boolean {
    return (j === 0 && this.stage.coverW !== undefined) || this.isBack(j);
  }

  /** Sheet j is the back Board. */
  isBack(j: number): boolean {
    return !!this.stage.back && j === this.stage.nSheets - 1;
  }

  /** How far the back Board is over: 0 with the Book open, 1 with it closed on its Back cover. */
  get closing(): number {
    const j = this.stage.nSheets - 1;
    if (!this.isBack(j)) return 0;
    const t = this.turns.find((x) => x.sheet === j);
    return t ? this.turnedPart(t) : Number(!!this.turned[j]);
  }

  /**
   * How far the Book is closed at either end, as its Boards lie, or with Sheet `j` `part` of the way over. With
   * `jumpZoom` a Board counts by its side (`side`).
   */
  closed(j = -1, part = 0): Closed {
    const over = (k: number) => {
      if (this.params.jumpZoom) return Number(this.side(k) === 'L');
      if (k === j) return part;
      const t = this.turns.find((x) => x.sheet === k);
      return t ? this.turnedPart(t) : Number(!!this.turned[k]);
    };
    const last = this.stage.nSheets - 1;
    return { front: last < 0 ? 0 : 1 - over(0), back: this.isBack(last) ? over(last) : 0 };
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
      board: { cx: 0, part: 0, off: 0, caught: false },
      rCap: Infinity,
      peek: null,
    };
    this.turns.push(t);
    return t;
  }

  /** Whether the pointer is on the Book, open or closed: a press there Turns or pulls it. */
  over(cx: number, cy: number): boolean {
    return !this.hit(cx, cy).outside;
  }

  /** A corner lifts, or is on its way down again. */
  get lifted(): boolean {
    return this.turns.some((t) => t.peek);
  }

  /** A Sheet Turns, or is held: one whose corner only lifts does not count. */
  get turning(): boolean {
    return this.turns.some((t) => !t.peek);
  }

  /**
   * The corner lifts to a small pose on the curl's own spring and lies down again after `hold` seconds. The Sheet keeps
   * the side it lies on: a press, `next` or `prev` takes it over like one that falls back. False when it cannot now: a
   * Sheet moves, or that side has none but a Board.
   */
  lift(corner: Corner, how: Lift, hold: number): boolean {
    if (this.pointer || this.turns.length) return false;
    const { dir, top } = corner;
    const j = dir === 1 ? this.firstRight() : this.lastLeft();
    if (j < this.least || j >= this.stage.nSheets || this.isBoard(j)) return false;
    if (this.mayLift && !this.mayLift(j)) return false;
    const g = { x: 1, y: top ? this.stage.pageH : 0 };
    const gEnd = { x: -1, y: g.y };
    const t = this.newTurn(j, dir, g, gEnd, dir === 1 ? g : gEnd);
    t.target = dir === 1 ? 'flat' : 'turned';
    t.peek = { how, corner, left: hold, rest: false };
    this.computeAxis(t); // drawn before the next tick, a left Page without it would show on the right
    return true;
  }

  /** The mouse is at (cx, cy), held up; null: gone. The nearest corner lifts near a Page's outer edge, and stays up there. */
  hover(at: { cx: number; cy: number } | null): void {
    this.hovered = this.pointer ? null : at;
    const corner = this.hovered && this.cornerAt(this.hovered.cx, this.hovered.cy);
    for (const { peek } of this.turns) {
      if (peek?.how !== HOVER) continue;
      if (corner?.dir !== peek.corner.dir || corner.top !== peek.corner.top) this.letDown(peek);
      else peek.left = Infinity; // back before it lay flat
    }
    this.liftHovered();
  }

  private cornerAt(cx: number, cy: number): Corner | null {
    const { x, y } = this.stage.project(cx, cy, 0);
    const H = this.stage.pageH;
    // one Page shown: the turned ones lie off the screen
    const out = this.stage.layout === 'spread' ? Math.abs(x) : x;
    if (out < NEAR || out > 1 || y < 0 || y > H) return null;
    return { dir: x > 0 ? 1 : -1, top: y > H / 2 };
  }

  /** Lifts the corner the mouse waits at, if it may now (`mayLift`). */
  liftHovered(): void {
    const corner = this.hovered && this.cornerAt(this.hovered.cx, this.hovered.cy);
    if (corner) this.lift(corner, HOVER, Infinity);
  }

  private letDown(peek: Peek): void {
    peek.left = 0;
    peek.rest = false;
  }

  /** Every lifted corner lies flat at once: the Book is laid out anew, or hidden. */
  dropLifts(): void {
    this.hovered = null;
    this.turns = this.turns.filter((t) => !t.peek);
  }

  /** Something else moves the Book: `taken` is its Sheet from now on, any other lifted corner lies down. */
  private endLifts(taken?: Turn): void {
    this.hovered = null;
    for (const t of this.turns) {
      if (t === taken) t.peek = null;
      else if (t.peek) this.letDown(t.peek);
    }
  }

  /** Hold a Turn under the pointer; returns its target and velocity before. */
  private grab(t: Turn, f: Vec2, cx: number, cy: number): { target: Target | null; v: Vec2 } {
    const was = { target: t.target, v: { ...t.s.v } };
    t.target = null;
    if (this.isBoard(t.sheet)) {
      const part = this.turnedPart(t);
      const caught = was.target !== null;
      t.board = {
        cx,
        part,
        off: (caught ? this.caughtOff(t, cx, cy) : (at: number) => this.boardOff(t, cx, cy, at))(part),
        caught,
      };
      t.s.v = { x: 0, y: 0 };
      return was;
    }
    t.corrected = false;
    t.anchorP = { ...t.s.x };
    t.anchorF = f;
    t.s.v = { x: 0, y: 0 };
    return was;
  }

  /**
   * The Board in flight that a press catches wherever it lands (#456): one that falls back, as the hand that let it go
   * may take it again, and any where there is no Sheet `j` to Turn. One on its way over leaves the press to the next Page.
   */
  private boardToCatch(j: number): Turn | undefined {
    const none = j < 0 || j >= this.stage.nSheets;
    return this.turns.find(
      (t) => this.isBoard(t.sheet) && (none || (t.target !== null && t.target === (t.dir === 1 ? 'flat' : 'turned'))),
    );
  }

  /** Held by its roll's edge: a paper Page coming back where one Page is shown. A board has no roll. */
  private rolls(t: Turn): boolean {
    return this.onePage(t) && t.dir === -1;
  }

  /**
   * A held Board keeps its grab point under the finger, while the Book changes size and place with it (#426). Not where
   * one Page is shown and the Board lies off the screen (the turned Cover) or its edge hardly moves at first (the back
   * one, as the Book grows): there a Page's width of the finger's way Turns it over.
   */
  private followsEdge(t: Turn): boolean {
    return this.stage.layout === 'spread' || (t.sheet === 0 && t.dir === 1);
  }

  /** How far right of a Board's grab point the finger is (page widths), were the Board `part` of the way over. */
  private boardOff(t: Turn, cx: number, cy: number, part: number): number {
    const angle = boardAngle(part);
    const closed = this.closed(t.sheet, part);
    return this.stage.project(cx, cy, t.g.x * Math.sin(angle), closed).x - t.g.x * Math.cos(angle);
  }

  /**
   * `boardOff` for a Board caught in flight, growing all the way from 0 to 1. Its own does not: near either end a rising
   * Board comes towards the viewer faster than it goes over, and the Book grows, so its grab point first moves the wrong
   * way on the screen, for up to about 50°. A press there found no place and dropped the Board flat (#456). On those
   * stretches the finger's way counts instead, two Page widths for the whole way over.
   */
  private caughtOff(t: Turn, cx: number, cy: number): (part: number) => number {
    const off = (part: number) => this.boardOff(t, cx, cy, part);
    /** Where `off` is lowest (`sign` 1) or highest (-1) between `lo` and `hi`; it has one such place there. */
    const turn = (lo: number, hi: number, sign: 1 | -1) => {
      for (let i = 0; i < 16; i++) {
        const [a, b] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
        if (sign * off(a) < sign * off(b)) hi = b;
        else lo = a;
      }
      return (lo + hi) / 2;
    };
    const [first, last] = [turn(0, 0.5, 1), turn(0.5, 1, -1)];
    return (part) => {
      const at = Math.min(last, Math.max(first, part));
      return off(at) + 2 * (part - at);
    };
  }

  /** How far over the finger holds Board `t`. */
  private boardUnder(t: Turn, cx: number, cy: number): number {
    const { cx: from, part, off } = t.board;
    if (!this.followsEdge(t)) {
      const open = { front: 0, back: 0 };
      const way = this.stage.project(cx, cy, 0, open).x - this.stage.project(from, cy, 0, open).x;
      return Math.min(1, Math.max(0, part - way));
    }
    // the further over, the further left the grab point lies, so the offset grows: halve towards the grabbed one
    const offAt = t.board.caught ? this.caughtOff(t, cx, cy) : (at: number) => this.boardOff(t, cx, cy, at);
    if (offAt(0) >= off) return 0;
    if (offAt(1) <= off) return 1;
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (offAt(mid) < off) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /**
   * One Page shown: ends the Turns whose Sheet has left the screen and only comes to rest there, which takes most of a
   * second. A drag back would catch such a Sheet by the forward Turn's grab, and it would lag behind the finger.
   */
  private landUnseen(): void {
    this.turns = this.turns.filter((t) => {
      const unseen = t.target === 'turned' && !this.isBoard(t.sheet) && t.axis && t.axis.p0.x + t.axis.r < SLIVER;
      if (unseen) this.turned[t.sheet] = true;
      return !unseen;
    });
  }

  /** Where the pointer is on the Book: the point itself, and the Book's nearest one. */
  private hit(cx: number, cy: number) {
    const raw = this.stage.project(cx, cy, 0);
    const spread = this.stage.layout === 'spread';
    // a closed Book is its Board: as wide, and past the Page above and below
    const shutBack = this.isBack(this.lastLeft());
    const shut = shutBack ? this.extent(this.stage.nSheets - 1) : this.index === 0 ? this.extent(0) : null;
    const left = shutBack ? -shut!.w : spread ? -1 : 0;
    const right = shut && !shutBack ? shut.w : 1;
    const over = shut?.board ?? 0;
    // a touch in the white margin around the page grabs the nearest point of the page
    const f = {
      x: Math.min(Math.max(raw.x, left), right),
      y: Math.min(Math.max(raw.y, -over), this.stage.pageH + over),
    };
    return { raw, f, spread, shutBack, left, outside: f.x !== raw.x || f.y !== raw.y };
  }

  down(id: number, cx: number, cy: number, time: number): void {
    if (this.pointer) return;
    const p = this.params;
    const { raw, f, spread, shutBack, left, outside } = this.hit(cx, cy);
    const edge = f.x > 1 - p.grabZone || f.x < left + p.grabZone;
    // where one Page is shown, its right half; the closed Back cover lies as the Cover does, mirrored
    const forward = f.x >= (spread ? 0 : shutBack ? -0.5 : 0.5);
    // away from the outer edge the Page is grabbed by that edge, which then eases to the finger (#69)
    let catchUp = !edge && !outside && p.catchUp > 0;
    let turn: Turn | null = null;
    let was: Pointer['was'] = null;
    let waits = false;
    if (!spread && !forward) this.landUnseen();
    const frozen = this.turns.find((t) => t.target === null);
    const j = forward ? this.firstRight() : this.lastLeft();
    const dir = forward ? 1 : -1;
    const existing = frozen ?? this.boardToCatch(j) ?? this.turns.find((t) => t.sheet === j);
    const lifted = !!existing?.peek;
    this.endLifts(cx < EDGE_PX ? undefined : existing);
    if (cx < EDGE_PX) {
      // leave the left screen edge to the system back swipe
    } else if (existing) {
      turn = existing;
      was = this.grab(turn, lifted ? raw : f, cx, cy); // from the margin too, with no jump
      // away from its edge a Page whose corner is up comes to the finger as a flat one does
      if (lifted && catchUp) turn.anchorF = { x: turn.anchorP.x, y: f.y };
    } else if (j < this.least || j >= this.stage.nSheets) {
      // nothing to Turn that way
    } else if (this.mayTurn && !this.mayTurn(j, dir, true)) {
      waits = true;
    } else if (this.isBoard(j)) {
      const g = { x: edge && !outside ? Math.max(Math.abs(f.x), 0.5) : 1, y: f.y };
      const gEnd = { x: -g.x, y: g.y };
      turn = this.newTurn(j, dir, g, gEnd, forward ? g : gEnd);
      const exact = this.followsEdge(turn);
      if (!exact) catchUp = false;
      // held as it lies; grabbed on the Book, its edge comes under the finger
      this.grab(turn, f, cx, cy);
      if (exact && !outside) turn.board.off = 0;
    } else if (forward) {
      // a drag can start anywhere: right half (right page) turns forward, left half back
      const g = catchUp ? { x: 1, y: f.y } : f;
      turn = this.newTurn(j, 1, g, { x: -g.x, y: g.y }, g);
      turn.corrected = true;
    } else {
      // The finger lands on the turned sheet's back: that sheet point is f mirrored across the spine. One Page shown, it
      // lies off the screen, and the finger leads its roll (`pose`).
      const g = { x: catchUp || !spread ? 1 : -f.x, y: f.y };
      const gEnd = { x: -g.x, y: g.y };
      turn = this.newTurn(j, -1, g, gEnd, gEnd);
      turn.corrected = true;
    }
    // from the margin the grabbed page point follows the finger's displacement (no jump to the finger)
    if (turn && outside && !was) this.grab(turn, raw, cx, cy);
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
      catchUp: catchUp && (fresh || lifted),
      tip: forward && !outside && (fresh || lifted || waits) && this.takesTip(f, j, fresh ? null : turn),
      held: null,
      lag: null,
      waits,
      samples: [{ t: time, cx, cy }],
    };
    // a Page held by its edge follows from the first px; one that comes to the finger waits for the drag
    if (turn && this.onePage(turn) && !this.pointer.catchUp && !this.pointer.tip) this.take(this.pointer, turn, cx, cy);
  }

  move(id: number, cx: number, cy: number, time: number): void {
    const ptr = this.pointer;
    if (!ptr || ptr.id !== id) return;
    ptr.x = cx;
    ptr.y = cy;
    ptr.samples.push({ t: time, cx, cy });
    this.trim(ptr.samples, time - 100);
    if (ptr.state === 'pressed') {
      const dx = cx - ptr.downX;
      const dy = cy - ptr.downY;
      // the axis is decided once, here, and stays locked until release
      if (Math.hypot(dx, dy) > this.params.dragThreshold) {
        // a tip is pulled up or down as much as across, where a vertical drag means nothing else
        ptr.tip &&= dx < 0;
        const steep = ptr.tip && !this.onVertical ? 3 : 1;
        if (steep * Math.abs(dx) >= Math.abs(dy)) {
          ptr.state = 'dragging';
          if ((ptr.turn || ptr.waits) && (ptr.was || dx < 0 === ptr.forward)) this.onPull?.();
          if (ptr.turn && this.onePage(ptr.turn)) {
            if (!ptr.held) this.take(ptr, ptr.turn, cx, cy);
          } else if (ptr.catchUp && ptr.turn) {
            const t = ptr.turn;
            const from = t.s.x;
            this.setHeld(t, cx, cy);
            ptr.lag = {
              s: { x: { x: from.x - t.s.x.x, y: from.y - t.s.x.y }, v: { x: 0, y: 0 } },
              left: this.params.catchUp,
            };
            t.s.x = from;
          }
          if (ptr.waits && dx < 0 === ptr.forward) this.ask(ptr);
        } else {
          // no Turn: a Sheet caught in flight lands where it was going, one only pressed falls back (#474)
          if (ptr.turn && !this.goOn(ptr.turn, ptr.was)) this.settleBack(ptr.turn);
          ptr.turn = null;
          if (!this.onVertical) return this.cancel(id); // and nobody wants the drag
          ptr.state = 'vertical';
        }
      }
    }
    if (ptr.state === 'vertical') this.reportVertical(ptr, 'move');
  }

  /**
   * The samples from `start` on, the first of them where the pointer was right then, between two moves. On slow frames
   * the moves come so far apart that the later ones alone may all lie at the release point: a swipe with no speed.
   */
  private trim(samples: Pointer['samples'], start: number): void {
    while (samples.length > 1 && samples[1]!.t <= start) samples.shift();
    const [a, b] = samples;
    if (!a || !b || a.t >= start) return;
    const k = (start - a.t) / (b.t - a.t);
    samples[0] = { t: start, cx: a.cx + k * (b.cx - a.cx), cy: a.cy + k * (b.cy - a.cy) };
  }

  private reportVertical(ptr: Pointer, phase: VerticalDrag['phase']): void {
    const a = ptr.samples[0]!;
    const b = ptr.samples[ptr.samples.length - 1]!;
    const dt = (b.t - a.t) / 1000;
    this.onVertical?.({ phase, dy: ptr.y - ptr.downY, vy: dt > 0.004 ? (b.cy - a.cy) / dt : 0 });
  }

  /**
   * Horizontal wheel / trackpad swipe (CSS px, ms): one Turn per gesture once |ΣdeltaX| passes the
   * threshold; later events, momentum included, are ignored until a new swipe (`wheelStep`).
   * Returns whether the event was horizontal (the host should preventDefault it).
   */
  wheel(dx: number, dy: number, time: number): boolean {
    if (Math.abs(dx) <= Math.abs(dy)) return false;
    const step = wheelStep(this.swipe, dx, time, this.params.wheelThreshold);
    if (step > 0) this.next();
    else if (step < 0) this.prev();
    return true;
  }

  /** How fast the finger moves on the Book as `closed` says, by default as it is now. */
  private velocity(ptr: Pointer, closed?: Closed): Vec2 {
    const a = ptr.samples[0]!;
    const b = ptr.samples[ptr.samples.length - 1]!;
    const dt = (b.t - a.t) / 1000;
    if (!(dt > 0.004)) return { x: 0, y: 0 }; // also NaN: `letGo`, which has no time
    // both seen with the Book as it is now: its size may have changed between them
    const [from, to] = [a, b].map((s) => this.stage.project(s.cx, s.cy, 0, closed)) as [Vec2, Vec2];
    return { x: (to.x - from.x) / dt, y: (to.y - from.y) / dt };
  }

  /** How fast the finger moves a held Board's grab point's image. */
  private boardVelocity(ptr: Pointer, t: Turn): Vec2 {
    const [a, b] = [ptr.samples[0]!, ptr.samples[ptr.samples.length - 1]!];
    const dt = (b.t - a.t) / 1000;
    if (!(dt > 0.004)) return { x: 0, y: 0 }; // also NaN: `letGo`, which has no time
    const perPx = (this.boardUnder(t, b.cx + 1, b.cy) - this.boardUnder(t, b.cx - 1, b.cy)) / 2;
    return { x: (-2 * t.g.x * perPx * (b.cx - a.cx)) / dt, y: 0 };
  }

  /** Release rule: a flick wins; otherwise the progress of the pose decides. */
  decide(t: Turn, vf: Vec2, x = t.s.x.x): Target {
    const p = this.params;
    if (vf.x < -p.flickVelocity) return 'turned';
    if (vf.x > p.flickVelocity) return 'flat';
    if (t.dir === 1) {
      const stageLeft = this.isBack(t.sheet) || this.stage.layout === 'spread' ? -1 : 0;
      const span = t.g.x - Math.max(t.gEnd.x, stageLeft);
      return span > 0 && (t.g.x - x) / span > p.completeAt ? 'turned' : 'flat';
    }
    const span = t.g.x - t.gEnd.x;
    return span > 0 && (x - t.gEnd.x) / span > p.completeAt ? 'flat' : 'turned';
  }

  up(id: number, cx: number, cy: number, time: number): void {
    const ptr = this.pointer;
    if (!ptr || ptr.id !== id) return;
    this.move(id, cx, cy, time);
    if (this.pointer !== ptr) return;
    this.pointer = null;
    if (ptr.state === 'vertical') return this.reportVertical(ptr, 'release');
    const t = ptr.turn;
    const tap = ptr.state === 'pressed' && time - ptr.downT < 350;
    if (tap && ptr.waits && !ptr.outside) this.ask(ptr);
    if (!t) return;
    // the pose follows the pointer only once a frame; on slow frames that pose is behind the release point
    if (ptr.state === 'dragging') this.hold(ptr, t, cx, cy);
    const vf = this.velocity(ptr);
    if (tap) {
      // A click on the Page Turns like ‹ ›: forward on the right, back on the left; beside the Page it does nothing.
      // A Sheet in flight caught by the press goes on as before, so quick clicks chain instead of stopping it.
      if (!this.goOn(t, ptr.was) && ptr.outside) this.settleBack(t);
      if (!ptr.outside) this.ask(ptr);
    } else {
      t.s.v = this.isBoard(t.sheet)
        ? this.boardVelocity(ptr, t)
        : { x: vf.x * (this.rolls(t) ? 2 : 1), y: this.onePage(t) ? 0 : vf.y };
      // a closed Book is larger: the same swipe closes it and opens it again, measured on the open one
      // a tip is pulled along the edge too: only the finger's way across counts
      const x = ptr.held?.tipFrom ? this.fingerOn(t, cx, cy).x : t.s.x.x;
      this.settleTo(t, this.decide(t, this.isBoard(t.sheet) ? this.velocity(ptr, { front: 0, back: 0 }) : vf, x));
    }
  }

  /** A Turn as ‹ › make it, the way of the side pressed. */
  private ask(ptr: Pointer): void {
    if (ptr.forward) this.next();
    else this.prev();
  }

  /** The end of a press whose release never came: as if let go where the pointer last was. */
  letGo(): void {
    const ptr = this.pointer;
    if (ptr) this.up(ptr.id, ptr.x, ptr.y, Infinity);
  }

  cancel(id: number): void {
    const ptr = this.pointer;
    if (!ptr || ptr.id !== id) return;
    this.pointer = null;
    if (ptr.state === 'vertical') this.reportVertical(ptr, 'cancel');
    if (ptr.turn) this.settleBack(ptr.turn);
  }

  /** A Turn caught in flight goes on as it was; false when the press caught none. */
  private goOn(t: Turn, was: Pointer['was']): boolean {
    if (!was) return false;
    t.target = was.target;
    t.s.v = was.v;
    return true;
  }

  /** Back to where the Turn started. */
  private settleBack(t: Turn): void {
    t.s.v = { x: 0, y: 0 };
    this.settleTo(t, t.dir === 1 ? 'flat' : 'turned');
  }

  /** Sheet j's width from the spine and how far it reaches past the Page above and below: the Cover is the front Board, the last Sheet may be the back one. */
  private extent(j: number): { w: number; board: number } {
    const board = this.stage.board ?? 0;
    const own = j === 0 ? this.stage.coverW : this.stage.backW;
    return j === 0 || this.isBack(j) ? { w: own ?? 1 + board, board } : { w: 1, board: 0 };
  }

  next(y = 0.5): void {
    const j = this.firstRight();
    const t = this.turns.find((x) => x.sheet === j);
    this.endLifts(t);
    if (j >= this.stage.nSheets) return;
    if (t) t.target = 'turned';
    else if (!this.mayTurn || this.mayTurn(j, 1)) {
      // by the Sheet's outer edge: anything beyond the grab point would stay folded until the last frame (#186)
      const g = { x: this.extent(j).w, y: y * this.stage.pageH };
      this.newTurn(j, 1, g, { x: -g.x, y: g.y }, g).target = 'turned';
    }
  }

  prev(y = 0.5): void {
    const j = this.lastLeft();
    const t = this.turns.find((x) => x.sheet === j);
    this.endLifts(t);
    if (j < this.least) return;
    if (t) this.settleTo(t, 'flat');
    else if (!this.mayTurn || this.mayTurn(j, -1)) {
      const g = { x: this.extent(j).w, y: y * this.stage.pageH };
      const gEnd = { x: -g.x, y: g.y };
      this.newTurn(j, -1, g, gEnd, gEnd).target = 'flat';
    }
  }

  /** How far a Sheet is over, 0 (flat on the right) to 1 (flat on the left); 0.5 is about upright. */
  turnedPart(t: Turn): number {
    if (this.isBoard(t.sheet)) return Math.min(1, Math.max(0, (t.g.x - t.s.x.x) / (2 * t.g.x)));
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
    return [...this.turns].sort(
      (a, b) => Number(over(a)) - Number(over(b)) || (over(a) ? a.sheet - b.sheet : b.sheet - a.sheet),
    );
  }

  /**
   * Start settling. A page heading back to flat is re-anchored at its far edge first (same pose this
   * frame), so paper beyond the grab point unrolls instead of staying creased until the last frame.
   * It moves straight back along the fold's normal: velocity across it would turn the fold on the way, and paper
   * would end up beyond the new anchor again, a curled corner until the last frame snaps it flat (#159, #71).
   */
  settleTo(t: Turn, target: Target): void {
    t.target = target;
    if (target !== 'flat' || this.isBoard(t.sheet)) return; // a stiff board has no crease to unroll
    this.computeAxis(t);
    if (!t.axis) return;
    const { n } = t.axis;
    const vn = t.s.v.x * n.x + t.s.v.y * n.y;
    t.s.v = { x: vn * n.x, y: vn * n.y };
    const { w, board } = this.extent(t.sheet);
    const re = anchorAtEdge(t.g, t.axis, w, this.stage.pageH, board);
    if (!re) return;
    t.rCap = t.axis.r;
    t.g = re.g;
    t.gEnd = { x: -re.g.x, y: re.g.y };
    t.s.x = re.p;
    this.computeAxis(t);
  }

  private rp() {
    const p = this.params;
    const { k, rMax } = this.stage.layout === 'single' ? ONE_PAGE : p;
    return { k, rMin: p.rMin, rMax, rSoft: p.rSoft };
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
    // a Page that comes to the finger stays flat until the drag starts
    if (ptr?.turn && !(ptr.state === 'pressed' && (ptr.catchUp || ptr.tip))) {
      if (ptr.lag) {
        ptr.lag.left -= dt;
        if (ptr.lag.left <= 1e-6)
          ptr.lag = null; // 1e-6: frame times summing to catchUp end it
        else stepSpring(ptr.lag.s, ORIGIN, CATCH_UP_OMEGA_T / p.catchUp, 1, dt);
      }
      this.hold(ptr, ptr.turn, ptr.x, ptr.y, dt);
    }
    for (const t of [...this.turns]) {
      if (t.peek) {
        if (!this.stepPeek(t, t.peek, dt)) this.turns.splice(this.turns.indexOf(t), 1);
        else this.computeAxis(t);
        continue;
      }
      if (t.target) {
        const goal = t.target === 'turned' ? t.gEnd : t.g;
        stepSpring(t.s, goal, this.onePage(t) ? Math.max(p.omega, ONE_PAGE.omega) : p.omega, p.zeta, dt);
        if (isSettled(t.s, goal)) {
          this.turns.splice(this.turns.indexOf(t), 1);
          this.turned[t.sheet] = t.target === 'turned';
          continue;
        }
      }
      this.computeAxis(t);
    }
    this.liftHovered();
  }

  /** A lifted corner's frame; false once it lies flat again. */
  private stepPeek(t: Turn, peek: Peek, dt: number): boolean {
    const flat = t.dir === 1 ? t.g : t.gEnd;
    const up = peek.left > 0;
    const goal = up
      ? { x: t.dir * (1 - peek.how.dx), y: Math.abs(flat.y - peek.how.dy) } // towards the middle from either end
      : flat;
    stepSpring(t.s, goal, up ? peek.how.up : peek.how.down, 1, dt);
    peek.left -= dt;
    // a fraction of a px from its goal, and slower than an eye sees
    const there = isSettled(t.s, goal, 4e-4, 4e-3);
    peek.rest = there && peek.left === Infinity;
    return up || !there;
  }

  /** A paper Page where one Page is shown: the finger holds it by `take` and `pose`, not as a Spread's (#506). */
  private onePage({ sheet }: Pick<Turn, 'sheet'>): boolean {
    return this.stage.layout === 'single' && !this.isBoard(sheet);
  }

  /** Whether a press at `f` takes Sheet `sheet` by its tip: of one whose corner is up (`up`), only by that corner. */
  private takesTip(f: Vec2, sheet: number, up: Turn | null): boolean {
    const H = this.stage.pageH;
    const along = Math.min(ONE_PAGE.tipAlong, H / 4); // a low Page keeps a middle
    if (!this.onePage({ sheet }) || f.x < 1 - ONE_PAGE.tipAcross || Math.min(f.y, H - f.y) > along) return false;
    return !up || up.g.y === (f.y > H / 2 ? H : 0);
  }

  /**
   * What the finger leads across the screen: the grabbed point's image; coming back, when that lies off the screen, the
   * roll's visible edge at the finger's height `y`.
   */
  private lead(t: Turn, y: number): number {
    if (!this.rolls(t)) return t.s.x.x;
    this.computeAxis(t);
    if (!t.axis) return 1;
    const { p0, n, r } = t.axis;
    return p0.x + (r - (y - p0.y) * n.y) / n.x;
  }

  /** One Page shown: the finger, now at (cx, cy), takes the Page as it lies. */
  private take(ptr: Pointer, t: Turn, cx: number, cy: number): void {
    const { tip } = ptr;
    if (tip && ptr.fresh) {
      // still flat, so its corner can become the point that is held
      t.g = { x: 1, y: t.g.y > this.stage.pageH / 2 ? this.stage.pageH : 0 };
      t.gEnd = { x: -1, y: t.g.y };
      t.s.x = { ...t.g };
    }
    this.computeAxis(t);
    const tilt = t.axis && Math.atan2(t.axis.n.y, t.axis.n.x);
    const from = this.fingerOn(t, ptr.downX, ptr.downY);
    const at = this.fingerOn(t, cx, cy);
    const lead = this.lead(t, from.y);
    // by its edge zone it keeps its place under the finger; from elsewhere its edge comes to the finger (#69)
    const off = ptr.catchUp ? 0 : lead - from.x;
    ptr.held = { y: from.y, off, lean: tilt ?? 0, tilt, tipFrom: tip ? { ...t.s.x } : null };
    // the way it is behind eases away
    const behind = tip ? 1 : lead - at.x - off;
    ptr.lag = { s: { x: { x: behind, y: 0 }, v: { x: 0, y: 0 } }, left: this.params.catchUp };
  }

  /** Where the finger is, at the height above the Book of the point it holds. */
  private fingerOn(t: Turn, cx: number, cy: number): Vec2 {
    return this.stage.project(cx, cy, t.axis && !this.rolls(t) ? deformPoint(t.g, t.axis).z : 0);
  }

  /** One Page shown: the finger's way across moves the fold 1:1, its way up and down tilts it; a tip comes to the finger. */
  private pose(ptr: Pointer, t: Turn, held: Held, cx: number, cy: number, dt: number): void {
    const H = this.stage.pageH;
    const at = this.fingerOn(t, cx, cy);
    const lag = ptr.lag?.s.x.x ?? 0;
    const tiltTo = (goal: number): Vec2 => {
      const from = held.tilt ?? goal;
      const tilt = (held.tilt = from + (goal - from) * (1 - Math.exp(-dt / ONE_PAGE.tiltEase)));
      return { x: Math.cos(tilt), y: Math.sin(tilt) };
    };
    const pulled = (n: Vec2, l: number): Vec2 => ({ x: t.g.x - l * n.x, y: t.g.y - l * n.y });
    if (held.tipFrom) {
      const upper = t.g.y > H / 2;
      const { tilt, pull } = tipFold(1 - at.x, upper ? H - at.y : at.y);
      const to = pulled(tiltTo(upper ? tilt : -tilt), pull);
      const from = held.tipFrom;
      t.s.x = { x: to.x + (from.x - to.x) * lag, y: to.y + (from.y - to.y) * lag };
      return;
    }
    const y = Math.min(H, Math.max(0, at.y));
    const x = at.x + held.off + lag;
    const back = this.rolls(t);
    const pull = Math.max(0, (back ? 1 : t.g.x) - x);
    const fold = back ? x : (t.g.x + x) / 2;
    const n = tiltTo(edgeTilt({ pull, up: at.y - held.y, above: H - y, below: y, fold, lean: held.lean }));
    if (!back) {
      t.s.x = pulled(n, pull / n.x);
      return;
    }
    // the further it is pulled, the further left its roll's edge lies: halve towards the finger
    let [lo, hi] = [0, 2 * t.g.x];
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      t.s.x = pulled(n, mid);
      if (this.lead(t, y) > x) lo = mid;
      else hi = mid;
    }
  }

  /** Held pose plus what is left of the catch-up. */
  private hold(ptr: Pointer, t: Turn, cx: number, cy: number, dt = 0): void {
    if (ptr.held) return this.pose(ptr, t, ptr.held, cx, cy, dt);
    this.setHeld(t, cx, cy);
    if (ptr.lag) t.s.x = { x: t.s.x.x + ptr.lag.s.x.x, y: t.s.x.y + ptr.lag.s.x.y };
  }

  /** Held pose from the finger (client px): a Board's, and a Spread's Page's. */
  private setHeld(t: Turn, cx: number, cy: number): void {
    if (this.isBoard(t.sheet)) {
      t.s.x = { x: t.g.x * (1 - 2 * this.boardUnder(t, cx, cy)), y: t.g.y };
      return;
    }
    if (!t.corrected) {
      const f = this.stage.project(cx, cy, 0);
      const base = {
        x: t.anchorP.x + f.x - t.anchorF.x,
        y: t.anchorP.y + f.y - t.anchorF.y,
      };
      t.s.x = this.steady(t, base);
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
