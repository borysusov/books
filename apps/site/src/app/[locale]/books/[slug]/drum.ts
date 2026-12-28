// The Switch as numbers: an endless drum with the Books on its sides, a quarter turn apart. Its place counts quarter turns:
// at a whole number a Book faces front, and one more brings up the next Book from below. The Shelf goes round (#406).

/** The Book in front at a whole `place`. */
export const bookAt = (place: number, count: number) => ((place % count) + count) % count;

/** How far Book `book` is from the front of the drum at `place`, the shorter way round: 1 is a quarter turn below. */
export const quartersFrom = (book: number, place: number, count: number) => {
  const below = (((book - place) % count) + count) % count;
  return below > count / 2 ? below - count : below;
};

/** The drum's place, and its speed in quarter turns a second. */
export type Motion = { x: number; v: number };

const OMEGA = 20; // rad/s: there after ~0.14 s, at rest after ~0.5 s
/** One Book on, the drum swings 7° past the face; a longer way, after quick steps, is damped so that it swings no further. */
const damping = (way: number) => (Math.abs(way) > 1 ? 0.75 : 0.62);

/** Where a spring let go at `from` is after `t` seconds on its way to `goal`. */
export function springAt(from: Motion, goal: number, t: number): Motion {
  const zeta = damping(goal - from.x);
  const decay = zeta * OMEGA;
  const wave = OMEGA * Math.sqrt(1 - zeta * zeta);
  const a = from.x - goal;
  const b = (from.v + decay * a) / wave;
  const [cos, sin, fade] = [Math.cos(wave * t), Math.sin(wave * t), Math.exp(-decay * t)];
  return {
    x: goal + fade * (a * cos + b * sin),
    v: fade * (wave * (b * cos - a * sin) - decay * (a * cos + b * sin)),
  };
}

/** Past this much of a quarter turn a release goes on to the next Book; a flick does at this many quarter turns a second. */
const COMPLETE_AT = 0.3;
const FLICK = 0.5;

/** Whether a drag released `x` quarter turns on, at speed `v`, goes on to the next Book; else it springs back. */
export function completes(x: number, v: number): boolean {
  const toward = Math.sign(x) * v;
  return toward > FLICK || (Math.abs(x) > COMPLETE_AT && toward >= -FLICK);
}

/** Where a Book's side of the drum lies when it faces front, CSS px in the Book's box: its middle and its height. */
export type Side = { x: number; y: number; h: number };
/** The perspective of the curl's camera (25° field of view): this many of the drum's heights away. */
const CAMERA = 2.26;

/**
 * How Book `book` shows on the drum at `place`: not at all once it has turned away from the camera. The drum is as high
 * as the side in front, and goes to the next one's height and place as it turns: a closed Book is large, an open one is
 * not (#426).
 */
export function faceAt(book: number, place: number, sides: Side[]) {
  const from = sides[bookAt(Math.floor(place), sides.length)]!;
  const to = sides[bookAt(Math.ceil(place), sides.length)]!;
  const mix = (k: keyof Side) => from[k] + (to[k] - from[k]) * (place - Math.floor(place));
  const [x, y, h] = [mix('x'), mix('y'), mix('h')];
  const quarters = quartersFrom(book, place, sides.length);
  const own = sides[book]!;
  return {
    opacity: Math.cos((quarters * Math.PI) / 2) > 0.5 / (CAMERA + 0.5) ? 1 : 0,
    transform:
      `translate(${x}px, ${y}px) perspective(${CAMERA * h}px) translateZ(${-h / 2}px) rotateX(${-quarters * 90}deg) ` +
      `translateZ(${h / 2}px) scale(${h / own.h}) translate(${-own.x}px, ${-own.y}px)`,
  };
}

const STEP = 1 / 120; // s between the keyframes of a turn: the browser goes straight from one to the next

/**
 * The whole turn to `goal`, for each Book's face: the browser runs it by itself, so nothing the page does meanwhile holds
 * it up. The duration in ms.
 */
export function drumPath(from: Motion, goal: number, sides: Side[]) {
  const places: number[] = [];
  for (let n = 0; ; n++) {
    const { x, v } = springAt(from, goal, n * STEP);
    if (Math.abs(x - goal) < 0.005 && Math.abs(v) < 0.05) break;
    places.push(x);
  }
  places.push(goal);
  return {
    faces: sides.map((_, book) => places.map((place) => faceAt(book, place, sides))),
    duration: (places.length - 1) * STEP * 1000,
  };
}
