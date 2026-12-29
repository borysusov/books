// What becomes of a Sheet that is let go: which side it goes to, how it starts on its way there, and when it has landed.

import type { Closed } from './frame';
import { boardVelocity } from './boards';
import { DEFAULTS } from './config';
import { fingerOn } from './follow';
import { anchorAtEdge, type Vec2 } from './math';
import { lastWay, type Sample } from './samples';
import { computeAxis } from './sheets';
import { isSettled, stepSpring } from './spring';
import { extent, isBack, isBoard, landingSpeed, leftEdge, onePage, rolls, type Stage } from './stage';
import type { Book, Pointer, Target, Turn, Was } from './turn';

const SLIVER = 0.01; // what is left on the screen of a Sheet as good as off it (page widths)

/** How fast the finger moves on the Book as `closed` says, by default as it is now. */
export function velocity(stage: Stage, samples: Sample[], closed?: Closed): Vec2 {
  const way = lastWay(samples);
  if (!way) return { x: 0, y: 0 };
  const { a, b, dt } = way;
  // both seen with the Book as it is now: its size may have changed between them
  const [from, to] = [stage.project(a.cx, a.cy, 0, closed), stage.project(b.cx, b.cy, 0, closed)];
  return { x: (to.x - from.x) / dt, y: (to.y - from.y) / dt };
}

/** Release rule: a flick wins (`vf`, the finger's speed); otherwise the progress of the pose decides (`x`, the grab point's image). */
export function decide({ stage }: Book, t: Turn, vf: Vec2, x: number): Target {
  const { flickVelocity, completeAt } = DEFAULTS;
  if (vf.x < -flickVelocity) return 'turned';
  if (vf.x > flickVelocity) return 'flat';
  if (t.dir === 1) {
    const stageLeft = isBack(stage, t.sheet) ? -1 : leftEdge(stage);
    const span = t.g.x - Math.max(t.gEnd.x, stageLeft);
    return span > 0 && (t.g.x - x) / span > completeAt ? 'turned' : 'flat';
  }
  const span = t.g.x - t.gEnd.x;
  return span > 0 && (x - t.gEnd.x) / span > completeAt ? 'flat' : 'turned';
}

/** The finger lets a Sheet go at (cx, cy): it goes on at the finger's speed, to the side `decide` says. */
export function release(book: Book, ptr: Pointer, t: Turn, cx: number, cy: number): void {
  const { stage } = book;
  const board = isBoard(stage, t.sheet);
  const vf = velocity(stage, ptr.samples);
  t.s.v = board
    ? boardVelocity(book, t, ptr.samples)
    : { x: vf.x * (rolls(stage, t) ? 2 : 1), y: onePage(stage, t.sheet) ? 0 : vf.y };
  // a closed Book is larger: the same swipe closes it and opens it again, measured on the open one
  const flick = board ? velocity(stage, ptr.samples, { front: 0, back: 0 }) : vf;
  // a tip is pulled along the edge too: only the finger's way across counts
  const x = ptr.held?.tipFrom ? fingerOn(book, t, cx, cy).x : t.s.x.x;
  settleTo(book, t, decide(book, t, flick, x));
}

/** A Turn caught in flight goes on as it was; false when the press caught none. */
export function goOn(t: Turn, was: Was | null): boolean {
  if (!was) return false;
  t.target = was.target;
  t.s.v = was.v;
  return true;
}

/** Back to where the Turn started. */
export function settleBack(book: Book, t: Turn): void {
  t.s.v = { x: 0, y: 0 };
  settleTo(book, t, t.dir === 1 ? 'flat' : 'turned');
}

/**
 * Start settling. A page heading back to flat is re-anchored at its far edge first (same pose this
 * frame), so paper beyond the grab point unrolls instead of staying creased until the last frame.
 * It moves straight back along the fold's normal: velocity across it would turn the fold on the way, and paper
 * would end up beyond the new anchor again, a curled corner until the last frame snaps it flat.
 */
export function settleTo(book: Book, t: Turn, target: Target): void {
  t.target = target;
  if (target !== 'flat' || isBoard(book.stage, t.sheet)) return; // a stiff board has no crease to unroll
  computeAxis(book, t);
  if (!t.axis) return;
  const { n } = t.axis;
  const vn = t.s.v.x * n.x + t.s.v.y * n.y;
  t.s.v = { x: vn * n.x, y: vn * n.y };
  const { w, board } = extent(book.stage, t.sheet);
  const re = anchorAtEdge(t.g, t.axis, w, book.stage.pageH, board);
  if (!re) return;
  t.rCap = t.axis.r;
  t.g = re.g;
  t.gEnd = { x: -re.g.x, y: re.g.y };
  t.s.x = re.p;
  computeAxis(book, t);
}

/** One Page shown: a Page on its way back (`target`) that lies flat to the eye, and only comes to rest there. */
export const looksFlat = ({ stage }: Book, t: Turn, target: Target | null): boolean =>
  target === 'flat' && onePage(stage, t.sheet) && t.g.x - t.s.x.x < SLIVER;

/** The frame of a Sheet on its way to `target`; false once it has landed there. */
export function stepLanding({ stage }: Book, t: Turn, target: Target, dt: number): boolean {
  const goal = target === 'turned' ? t.gEnd : t.g;
  stepSpring(t.s, goal, landingSpeed(stage, t.sheet), dt);
  return !isSettled(t.s, goal);
}

/**
 * One Page shown: ends the Turns whose Sheet has left the screen and only comes to rest there, which takes most of a
 * second. A drag back would catch such a Sheet by the forward Turn's grab, and it would lag behind the finger.
 */
export function landUnseen(book: Book): void {
  book.turns = book.turns.filter((t) => {
    const unseen = t.target === 'turned' && onePage(book.stage, t.sheet) && t.axis && t.axis.p0.x + t.axis.r < SLIVER;
    if (unseen) book.turned[t.sheet] = true;
    return !unseen;
  });
}
