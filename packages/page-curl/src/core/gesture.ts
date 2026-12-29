// The Page Turn's gestures: idle → pressed → dragging → settling → idle, and the one way in, `TurnController`.
// Several turns can be in flight at once (a flick while the previous page is still settling).
//
// The rules lie beside it, one file each:
//   stage.ts    what is a Board, and what one Page and a Spread do differently (the viewer has its own)
//   turn.ts     what a Turn, the pointer and the Book are made of
//   sheets.ts   on which side each Sheet counts, and how far over it is
//   press.ts    where a press lands, and which Sheet it chooses (`chooseSheet`)
//   follow.ts   how a held Page follows the finger (its tilt where one Page is shown: pull.ts)
//   boards.ts   how a stiff Board does
//   samples.ts  the finger's last moments, for its speed
//   release.ts  where a Sheet goes when let go, and how it lands
//   corners.ts  a corner that only lifts

import { DEFAULTS } from './config';
import { cornerAt, HOVER, letDown, stepPeek } from './corners';
import { follow, hold, startDrag, take } from './follow';
import type { Closed } from './frame';
import type { Spine } from './math';
import { chooseSheet, grab, hit, startTurn, takesTip, type Hit } from './press';
import { goOn, landUnseen, looksFlat, release, settleBack, settleTo, stepLanding } from './release';
import { lastWay, trim } from './samples';
import {
  closedAt,
  computeAxis,
  countLeft,
  drawOrder,
  firstRight,
  lastLeft,
  partOver,
  turnedPart,
  underSheets,
} from './sheets';
import { extent, followsEdge, isBack, isBoard, isSpread, onePage, spineOf, type Stage } from './stage';
import { newTurn, type Corner, type Lift, type Pointer, type Target, type Turn } from './turn';
import { wheelGesture, wheelStep } from './wheel';

export type { Stage } from './stage';
export type { Corner, Lift, Target, Turn } from './turn';

/** A vertical drag handed to the host: dy is the offset from the press, vy the velocity (CSS px, px/s). */
export type VerticalDrag = { phase: 'move' | 'release' | 'cancel'; dy: number; vy: number };

/** What a finger takes hold of. */
type Taken = Pick<Pointer, 'turn' | 'fresh' | 'lifted' | 'beforePress' | 'catchUp' | 'tip'>;

const EDGE_PX = 20; // no Turn starts this close to the screen's left edge (iOS back swipe)

export class TurnController {
  turned: boolean[] = [];
  turns: Turn[] = [];
  pointer: Pointer | null = null;
  stage: Stage;
  /** Vertical drags go here; without it they do nothing. */
  onVertical: ((d: VerticalDrag) => void) | undefined;
  /** Whether a corner may lift now. */
  mayLift: () => boolean = () => true;
  /** A drag takes hold of a Page: the Visitor pulls it. */
  onPull: (() => void) | undefined;
  /** Where the mouse is, held up: a corner there lifts once nothing else moves, also when the Book moved under it. */
  private hovered: { cx: number; cy: number } | null = null;
  /** The sideways wheel swipe; the viewer gives the page's one (`turnSwipe`). */
  swipe = wheelGesture();

  constructor(stage: Stage, onVertical?: (d: VerticalDrag) => void) {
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

  // The Book as it lies.

  /** Sheets turned, counting each in-flight Sheet by its Turn's target (a held one by the side it started from). */
  get index(): number {
    return countLeft(this);
  }

  /** The first Sheet that Turns, and so the fewest Sheets turned. */
  get least(): number {
    return this.stage.first ?? 0;
  }

  get spine(): Spine {
    return spineOf(this.stage);
  }

  get animating(): boolean {
    return this.pointer !== null || this.turns.some((t) => t.target !== null && !t.peek?.rest);
  }

  /** A corner lifts, or is on its way down again. */
  get lifted(): boolean {
    return this.turns.some((t) => t.peek);
  }

  /** A Sheet Turns, or is held: one whose corner only lifts does not count. */
  get turning(): boolean {
    return this.turns.some((t) => !t.peek);
  }

  /** Sheet j is the back Board. */
  isBack(j: number): boolean {
    return isBack(this.stage, j);
  }

  /** How far the back Board is over: 0 with the Book open, 1 with it closed on its Back cover. */
  get closing(): number {
    const j = this.stage.nSheets - 1;
    return this.isBack(j) ? partOver(this, j) : 0;
  }

  /** How far the Book is closed at either end, as its Boards lie, or with Sheet `j` `part` of the way over (`closedAt`). */
  closed(j = -1, part = 0): Closed {
    return closedAt(this, j, part);
  }

  /** The top flat page on each side, excluding sheets that are in flight (for the under quads). */
  underSheets(): { left: number; right: number } {
    return underSheets(this);
  }

  /** How far a Sheet in flight is over, 0 (flat on the right) to 1 (flat on the left); 0.5 is about upright. */
  turnedPart(t: Turn): number {
    return turnedPart(this.stage, t);
  }

  /** The Sheets in flight, bottom to top. */
  drawOrder(): Turn[] {
    return drawOrder(this);
  }

  /** Whether the pointer is on the Book, open or closed: a press there Turns or pulls it. */
  over(cx: number, cy: number): boolean {
    return !hit(this, cx, cy).outside;
  }

  // Lifted corners.

  /**
   * The corner lifts to a small pose on the curl's own spring and lies down again after `hold` seconds. The Sheet keeps
   * the side it lies on: a press, `next` or `prev` takes it over like one that falls back. False when it cannot now: a
   * Sheet moves, or that side has none but a Board.
   */
  lift(corner: Corner, how: Lift, hold: number): boolean {
    if (this.pointer || this.turns.length) return false;
    const { dir, top } = corner;
    const j = dir === 1 ? firstRight(this) : lastLeft(this);
    if (j < this.least || j >= this.stage.nSheets || isBoard(this.stage, j) || !this.mayLift()) return false;
    const t = newTurn(j, dir, { x: 1, y: top ? this.stage.pageH : 0 });
    t.target = dir === 1 ? 'flat' : 'turned';
    t.peek = { how, corner, left: hold, rest: false };
    this.turns.push(t);
    computeAxis(this, t); // drawn before the next tick, a left Page without it would show on the right
    return true;
  }

  /** The mouse is at (cx, cy), held up; null: gone. The nearest corner lifts near a Page's outer edge, and stays up there. */
  hover(at: { cx: number; cy: number } | null): void {
    this.hovered = this.pointer ? null : at;
    const corner = this.hoveredCorner();
    for (const { peek } of this.turns) {
      if (peek?.how !== HOVER) continue;
      if (corner?.dir !== peek.corner.dir || corner.top !== peek.corner.top) letDown(peek);
      else peek.left = Infinity; // back before it lay flat
    }
    this.liftHovered();
  }

  private hoveredCorner(): Corner | null {
    if (!this.hovered || !this.mayLift()) return null;
    return cornerAt(this.stage, this.hovered.cx, this.hovered.cy);
  }

  /** Lifts the corner the mouse waits at. */
  private liftHovered(): void {
    const corner = this.hoveredCorner();
    if (corner) this.lift(corner, HOVER, Infinity);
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
      else if (t.peek) letDown(t.peek);
    }
  }

  // The pointer.

  down(id: number, cx: number, cy: number, time: number): void {
    if (this.pointer) return;
    const at = hit(this, cx, cy);
    const ptr: Pointer = {
      id,
      state: 'pressed',
      downX: cx,
      downY: cy,
      downT: time,
      x: cx,
      y: cy,
      outside: at.outside,
      forward: at.forward,
      ...this.takeSheet(at, cx, cy),
      held: null,
      lag: null,
      samples: [{ t: time, cx, cy }],
    };
    this.pointer = ptr;
    // a Page held by its edge follows from the first px; one that comes to the finger waits for the drag
    const { turn } = ptr;
    if (turn && onePage(this.stage, turn.sheet) && !ptr.catchUp && !ptr.tip) take(this, ptr, turn, cx, cy);
  }

  /** The Sheet a finger down at (cx, cy) takes, if any, and how it holds it. */
  private takeSheet(at: Hit, cx: number, cy: number): Taken {
    const { stage } = this;
    const { raw, f, outside, forward } = at;
    if (!isSpread(stage) && !forward) landUnseen(this);
    const { sheet: j, dir, caught } = chooseSheet(this, forward);
    const lifted = !!caught?.peek;
    const swipesBack = cx < EDGE_PX; // leave the left screen edge to the system back swipe
    this.endLifts(swipesBack ? undefined : caught);

    // away from the outer edge the Page is grabbed by that edge, which then eases to the finger
    let catchUp = !at.edge && !outside;
    let turn: Turn | null = null;
    let beforePress: Pointer['beforePress'] = null;
    if (swipesBack) {
      // nothing is held
    } else if (caught) {
      turn = caught;
      beforePress = grab(this, turn, lifted ? raw : f, cx, cy); // from the margin too, with no jump
      // away from its edge a Page whose corner is up comes to the finger as a flat one does
      if (lifted && catchUp) turn.anchorF = { x: turn.anchorP.x, y: f.y };
    } else if (j < this.least || j >= stage.nSheets) {
      // nothing to Turn that way
    } else {
      turn = startTurn(this, { sheet: j, dir }, at, catchUp, cx, cy);
      if (isBoard(stage, j) && !followsEdge(stage, turn)) catchUp = false; // held as it lies
    }

    const fresh = !!turn && !beforePress;
    return {
      turn,
      fresh,
      lifted,
      beforePress,
      catchUp: catchUp && (fresh || lifted),
      tip: forward && !outside && (fresh || lifted) && takesTip(stage, f, j, fresh ? null : turn),
    };
  }

  /**
   * One Page shown: a drag Turns the way it goes, wherever it starts. One against the half it was pressed in leaves that
   * half's Sheet and takes the other, whose edge comes to the finger. A Page caught in flight stays the one held, unless
   * it already looks flat, and so does the half's own where there is none to Turn the other way.
   */
  private takeByWay(ptr: Pointer, forward: boolean): void {
    if (isSpread(this.stage) || forward === ptr.forward) return;
    const { turn, beforePress } = ptr;
    if (turn && beforePress && !ptr.lifted) {
      if (!looksFlat(this, turn, beforePress.target)) return;
      this.drop(turn);
      this.turned[turn.sheet] = false;
    } else {
      const other = chooseSheet(this, forward);
      const none = other.sheet < this.least || other.sheet >= this.stage.nSheets;
      if (other.caught ? other.caught === turn : none) return;
      if (turn && ptr.fresh) this.drop(turn);
      else if (turn) settleBack(this, turn);
    }
    // no edge zone and no margin on this side: the Page always comes to the finger
    const at = { ...hit(this, ptr.downX, ptr.downY), outside: false, edge: false, forward };
    Object.assign(ptr, { forward, held: null, lag: null }, this.takeSheet(at, ptr.downX, ptr.downY));
  }

  private drop(turn: Turn): void {
    this.turns = this.turns.filter((t) => t !== turn);
  }

  move(id: number, cx: number, cy: number, time: number): void {
    const ptr = this.pointer;
    if (!ptr || ptr.id !== id) return;
    ptr.x = cx;
    ptr.y = cy;
    ptr.samples.push({ t: time, cx, cy });
    trim(ptr.samples, time - 100);
    if (ptr.state === 'pressed') {
      const dx = cx - ptr.downX;
      const dy = cy - ptr.downY;
      // the axis is decided once, here, and stays locked until release
      if (Math.hypot(dx, dy) > DEFAULTS.dragThreshold) {
        // a tip is pulled up or down as much as across, where a vertical drag means nothing else
        ptr.tip &&= dx < 0;
        const steep = ptr.tip && !this.onVertical ? 3 : 1;
        if (steep * Math.abs(dx) >= Math.abs(dy)) {
          ptr.state = 'dragging';
          this.takeByWay(ptr, dx < 0);
          const turns = dx < 0 === ptr.forward; // the way the held side Turns
          if (ptr.turn && (ptr.beforePress || turns)) this.onPull?.();
          if (ptr.turn) startDrag(this, ptr, ptr.turn);
        } else {
          // no Turn: a Sheet caught in flight lands where it was going, one only pressed falls back
          if (ptr.turn && !goOn(ptr.turn, ptr.beforePress)) settleBack(this, ptr.turn);
          ptr.turn = null;
          if (!this.onVertical) return this.cancel(id); // and nobody wants the drag
          ptr.state = 'vertical';
        }
      }
    }
    if (ptr.state === 'vertical') this.reportVertical(ptr, 'move');
  }

  private reportVertical(ptr: Pointer, phase: VerticalDrag['phase']): void {
    const way = lastWay(ptr.samples);
    this.onVertical?.({ phase, dy: ptr.y - ptr.downY, vy: way ? (way.b.cy - way.a.cy) / way.dt : 0 });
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
    if (!t) return;
    if (tap) {
      // A click on the Page Turns like ‹ ›: forward on the right, back on the left; beside the Page it does nothing.
      // A Sheet in flight caught by the press goes on as before, so quick clicks chain instead of stopping it.
      if (!goOn(t, ptr.beforePress) && ptr.outside) settleBack(this, t);
      if (!ptr.outside) this.ask(ptr);
      return;
    }
    // the pose follows the pointer only once a frame; on slow frames that pose is behind the release point
    if (ptr.state === 'dragging') hold(this, ptr, t, cx, cy);
    release(this, ptr, t, cx, cy);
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
    if (ptr.turn) settleBack(this, ptr.turn);
  }

  // Turns with no finger on the Page.

  /**
   * A sideways wheel / trackpad swipe (`dx` CSS px, `time` ms): one Turn per gesture once |ΣdeltaX| passes the
   * threshold; later events, momentum included, are ignored until a new swipe (`wheelStep`).
   */
  wheel(dx: number, time: number): void {
    const step = wheelStep(this.swipe, dx, time, DEFAULTS.wheelThreshold);
    if (step > 0) this.next();
    else if (step < 0) this.prev();
  }

  next(): void {
    const j = firstRight(this);
    const t = this.turns.find((x) => x.sheet === j);
    this.endLifts(t);
    if (j >= this.stage.nSheets) return;
    if (t) t.target = 'turned';
    else this.turnByItself(j, 1, 'turned');
  }

  prev(): void {
    const j = lastLeft(this);
    const t = this.turns.find((x) => x.sheet === j);
    this.endLifts(t);
    if (j < this.least) return;
    if (t) settleTo(this, t, 'flat');
    else this.turnByItself(j, -1, 'flat');
  }

  private turnByItself(j: number, dir: 1 | -1, target: Target): void {
    // by the Sheet's outer edge: anything beyond the grab point would stay folded until the last frame
    const t = newTurn(j, dir, { x: extent(this.stage, j).w, y: 0.5 * this.stage.pageH });
    t.target = target;
    this.turns.push(t);
  }

  /** Advance one frame. dt in real seconds. */
  tick(dt: number): void {
    const ptr = this.pointer;
    if (ptr?.turn) follow(this, ptr, ptr.turn, dt);
    for (const t of [...this.turns]) {
      const moving = t.peek ? stepPeek(t, t.peek, dt) : !t.target || stepLanding(this, t, t.target, dt);
      if (moving) {
        computeAxis(this, t);
        continue;
      }
      this.turns.splice(this.turns.indexOf(t), 1);
      if (!t.peek) this.turned[t.sheet] = t.target === 'turned';
    }
    this.liftHovered();
  }
}
