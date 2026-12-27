// How a held Sheet follows the finger, frame by frame. A Board and a Spread's Page: `setHeld`. A paper Page where one
// Page is shown: `take`, then `pose` (#506), with the fold's tilt from pull.ts.

import { ONE_PAGE } from './config';
import { boardUnder } from './boards';
import { axisFromPointer, deformPoint, type Vec2 } from './math';
import { edgeTilt, tipFold } from './pull';
import { computeAxis, MIN_R } from './sheets';
import { stepSpring } from './spring';
import { foldRadius, isBoard, onePage, rolls, spineOf } from './stage';
import type { Book, Held, Pointer, Turn } from './turn';

// ω·T for the catch-up spring: (1 + ωT)·e^(−ωT) ≈ 0.7 %, so the last step to exact at T is invisible
const CATCH_UP_OMEGA_T = 7;
const ORIGIN: Vec2 = { x: 0, y: 0 };

/** The press became a drag: the finger takes the Page, or its grabbed edge starts towards the finger (#69). */
export function startDrag(book: Book, ptr: Pointer, t: Turn): void {
  if (onePage(book.stage, t.sheet)) {
    if (!ptr.held) take(book, ptr, t, ptr.x, ptr.y);
  } else if (ptr.catchUp) {
    const from = t.s.x;
    setHeld(book, t, ptr.x, ptr.y);
    ptr.lag = {
      s: { x: { x: from.x - t.s.x.x, y: from.y - t.s.x.y }, v: { x: 0, y: 0 } },
      left: book.params.catchUp,
    };
    t.s.x = from;
  }
}

/** A held Sheet's frame. */
export function follow(book: Book, ptr: Pointer, t: Turn, dt: number): void {
  // a Page that comes to the finger stays flat until the drag starts
  if (ptr.state === 'pressed' && (ptr.catchUp || ptr.tip)) return;
  if (ptr.lag) {
    ptr.lag.left -= dt;
    if (ptr.lag.left <= 1e-6)
      ptr.lag = null; // 1e-6: frame times summing to catchUp end it
    else stepSpring(ptr.lag.s, ORIGIN, CATCH_UP_OMEGA_T / book.params.catchUp, 1, dt);
  }
  hold(book, ptr, t, ptr.x, ptr.y, dt);
}

/** Held pose plus what is left of the catch-up. */
export function hold(book: Book, ptr: Pointer, t: Turn, cx: number, cy: number, dt = 0): void {
  if (ptr.held) return pose(book, ptr, t, ptr.held, cx, cy, dt);
  setHeld(book, t, cx, cy);
  if (ptr.lag) t.s.x = { x: t.s.x.x + ptr.lag.s.x.x, y: t.s.x.y + ptr.lag.s.x.y };
}

/** Held pose from the finger (client px): a Board's, and a Spread's Page's. */
function setHeld(book: Book, t: Turn, cx: number, cy: number): void {
  const { stage, params } = book;
  if (isBoard(stage, t.sheet)) {
    t.s.x = { x: t.g.x * (1 - 2 * boardUnder(book, t, cx, cy)), y: t.g.y };
    return;
  }
  if (!t.corrected) {
    const f = stage.project(cx, cy, 0);
    const base = {
      x: t.anchorP.x + f.x - t.anchorF.x,
      y: t.anchorP.y + f.y - t.anchorF.y,
    };
    t.s.x = steady(t.g, base, stage.pageH, params.grabZone);
    return;
  }
  // Perspective: the image of G is lifted, so put it on the finger's ray at its own height.
  let h = 0;
  for (let i = 0; i < 6; i++) {
    const P = stage.project(cx, cy, h);
    t.s.x = P;
    const a = axisFromPointer(t.g, P, foldRadius(stage, params), spineOf(stage), MIN_R, t.rCap);
    if (!a) break;
    const nh = deformPoint(t.g, a).z;
    if (Math.abs(nh - h) < 1e-7) break;
    h = nh;
  }
  t.s.x = steady(t.g, t.s.x, stage.pageH, params.grabZone);
}

/**
 * A held pose `P` of a Page grabbed at `g`, with the fold's tilt damped while the pull is short: its vertical part counts
 * as dx / w of itself, w growing from 0 at a corner to the edge zone (`grabZone`) at the middle of the edge. From the
 * middle a finger moved up and down near where it grabbed no longer swings the fold to fold the top, then the bottom
 * corner over (#159); a corner pulls as before, and a pull longer than the edge zone (every catch-up, #69) follows exactly.
 */
export function steady(g: Vec2, P: Vec2, pageH: number, grabZone: number): Vec2 {
  const w = (grabZone * Math.max(0, Math.min(g.y, pageH - g.y))) / (pageH / 2);
  const dx = Math.abs(P.x - g.x);
  return dx < w ? { x: P.x, y: g.y + ((P.y - g.y) * dx) / w } : P;
}

/** One Page shown: the finger, now at (cx, cy), takes the Page as it lies. */
export function take(book: Book, ptr: Pointer, t: Turn, cx: number, cy: number): void {
  const { tip } = ptr;
  const H = book.stage.pageH;
  if (tip && ptr.fresh) {
    // still flat, so its corner can become the point that is held
    t.g = { x: 1, y: t.g.y > H / 2 ? H : 0 };
    t.gEnd = { x: -1, y: t.g.y };
    t.s.x = { ...t.g };
  }
  computeAxis(book, t);
  const tilt = t.axis && Math.atan2(t.axis.n.y, t.axis.n.x);
  const from = fingerOn(book, t, ptr.downX, ptr.downY);
  const at = fingerOn(book, t, cx, cy);
  const x = lead(book, t, from.y);
  // by its edge zone it keeps its place under the finger; from elsewhere its edge comes to the finger (#69)
  const off = ptr.catchUp ? 0 : x - from.x;
  ptr.held = { y: from.y, off, lean: tilt ?? 0, tilt, tipFrom: tip ? { ...t.s.x } : null };
  // the way it is behind eases away
  const behind = tip ? 1 : x - at.x - off;
  ptr.lag = { s: { x: { x: behind, y: 0 }, v: { x: 0, y: 0 } }, left: book.params.catchUp };
}

/** Where the finger is, at the height above the Book of the point it holds. */
export function fingerOn({ stage }: Book, t: Turn, cx: number, cy: number): Vec2 {
  return stage.project(cx, cy, t.axis && !rolls(stage, t) ? deformPoint(t.g, t.axis).z : 0);
}

/**
 * What the finger leads across the screen: the grabbed point's image; coming back, when that lies off the screen, the
 * roll's visible edge at the finger's height `y`.
 */
function lead(book: Book, t: Turn, y: number): number {
  if (!rolls(book.stage, t)) return t.s.x.x;
  computeAxis(book, t);
  if (!t.axis) return 1;
  const { p0, n, r } = t.axis;
  return p0.x + (r - (y - p0.y) * n.y) / n.x;
}

/** One Page shown: the finger's way across moves the fold 1:1, its way up and down tilts it; a tip comes to the finger. */
function pose(book: Book, ptr: Pointer, t: Turn, held: Held, cx: number, cy: number, dt: number): void {
  const H = book.stage.pageH;
  const at = fingerOn(book, t, cx, cy);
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
  const back = rolls(book.stage, t);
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
    if (lead(book, t, y) > x) lo = mid;
    else hi = mid;
  }
}
