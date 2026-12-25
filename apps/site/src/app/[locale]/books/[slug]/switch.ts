import { wheelStep, type WheelGesture } from '@books/page-curl/wheel';

/**
 * The Switch's spring: the cube's turn in quarter turns (0 = the current face, ±1 = the neighbouring one).
 * Underdamped for a slight overshoot; ω and ζ give ~8 % of it (7° past the face), there
 * first after ~0.14 s and settled in ~0.5 s (docs/plan.md "Apple guidelines").
 */
export type Spring = { x: number; v: number };

const OMEGA = 20; // rad/s
const ZETA = 0.62;
/** The spring of a turn with another one waiting behind it, which it gives way to as soon as it is there. */
const OMEGA_QUICK = 36;
const H = 1 / 1000; // fixed substep, s
/** Starting velocity of the bounce of a Shelf with one Book (quarter turns/s): a ~10° swing out and back. */
export const BOUNCE = 4;

/** The Book after (`dir` 1) or before (-1) Book `i` of `count`: the Shelf goes round (#406). With one Book, itself. */
export const neighbour = (i: number, dir: 1 | -1, count: number) => (i + dir + count) % count;

/** Advance by `dt` seconds towards `target`; true (and exactly on `target`) once nothing visible moves any more. */
export function stepSwitch(s: Spring, target: number, dt: number, quick = false): boolean {
  const w = quick ? OMEGA_QUICK : OMEGA;
  // the browser's own time goes on through a long frame (`cubePath`), so the spring does too; the substeps keep it stable
  for (let left = Math.min(dt, 2); left > 0; left -= H) {
    const h = Math.min(H, left);
    s.v += (-w * w * (s.x - target) - 2 * ZETA * w * s.v) * h;
    s.x += s.v * h;
  }
  if (Math.abs(s.x - target) > 0.005 || Math.abs(s.v) > 0.05) return false;
  s.x = target;
  s.v = 0;
  return true;
}

/** Starting values, tuned by feel: past this much of a quarter turn a release completes; a flick, in quarter turns/s. */
const COMPLETE_AT = 0.3;
const FLICK = 0.5;

/**
 * Release rule for a drag `x` quarter turns from the current face, moving at `v` quarter turns/s: a flick towards the
 * next face completes the Switch, a flick back springs back, otherwise past the threshold completes.
 */
export function completes(x: number, v: number): boolean {
  const toward = Math.sign(x) * v;
  return toward > FLICK || (Math.abs(x) > COMPLETE_AT && toward >= -FLICK);
}

const WHEEL_THRESHOLD = 40; // CSS px, as for a horizontal wheel Turn

/**
 * A wheel / trackpad event (CSS px, ms): ±1 (down: the next Book) once per mostly vertical swipe, when |ΣdeltaY| passes
 * the threshold; momentum gives 0. Turns and Switches share one "new swipe" rule (`wheelStep`).
 */
export function wheelSwitch(w: WheelGesture, dx: number, dy: number, time: number): -1 | 0 | 1 {
  return Math.abs(dy) > Math.abs(dx) ? wheelStep(w, dy, time, WHEEL_THRESHOLD) : 0;
}

/** Where a Book's side of the cube lies when it faces front, CSS px in the Book's box: its middle and its height. */
export type Side = { x: number; y: number; h: number };
/** The perspective of the curl's camera (25° field of view): this many of the cube's heights away. */
const CAMERA = 2.26;

/**
 * The transforms of the cube's two faces at `turn` quarter turns, the way `dir` says; null for one that has turned away
 * from the camera, so no other Book shows. The cube is as high as the side in front, and goes to the next one's height
 * and place as it turns, both Books with it: a closed Book is large, an open one is not (#426). Each face is laid out
 * where its Book stands, so at rest it has no transform. On the faces themselves: nothing in them changes, so the browser
 * moves two finished layers and paints nothing.
 */
export function cubeFaces(turn: number, dir: 1 | -1, from: Side, to: Side) {
  const [a, b] = sides(turn, dir, from, to);
  const at = (f: Turned) => (f.quarters === 0 ? 'none' : f.shown ? f.transform : null);
  return { from: at(a), to: at(b) };
}

type Turned = { quarters: number; shown: boolean; transform: string };

function sides(turn: number, dir: 1 | -1, from: Side, to: Side): [Turned, Turned] {
  const part = turn * dir;
  const mix = (k: keyof Side) => from[k] + (to[k] - from[k]) * part;
  const [x, y, h] = [mix('x'), mix('y'), mix('h')];
  const face = (side: Side, quarters: number) => ({
    quarters,
    shown: Math.cos((quarters * Math.PI) / 2) > 0.5 / (CAMERA + 0.5),
    transform:
      `translate(${x}px, ${y}px) perspective(${CAMERA * h}px) translateZ(${-h / 2}px) rotateX(${quarters * 90}deg) ` +
      `translateZ(${h / 2}px) scale(${h / side.h}) translate(${-side.x}px, ${-side.y}px)`,
  });
  return [face(from, turn), face(to, turn - dir)];
}

const STEP = 1 / 120; // s between the keyframes of a turn: the browser goes straight from one to the next

/**
 * The rest of a turn, from the spring `s` to `target`, as one animation for each face: the browser runs it by itself, so
 * nothing the page does meanwhile holds the cube. In ms.
 */
export function cubePath(s: Spring, target: number, quick: boolean, dir: 1 | -1, from: Side, to: Side) {
  const at = { ...s };
  const frames: [Keyframe[], Keyframe[]] = [[], []];
  for (let there = false, n = 0; n < 600; n++) {
    sides(at.x, dir, from, to).forEach((f, i) => frames[i]!.push({ transform: f.transform, opacity: f.shown ? 1 : 0 }));
    if (there) break;
    there = stepSwitch(at, target, STEP, quick);
  }
  return { from: frames[0], to: frames[1], duration: (frames[0].length - 1) * STEP * 1000 };
}
