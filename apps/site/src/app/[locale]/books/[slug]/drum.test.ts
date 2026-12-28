import { describe, expect, test } from 'vitest';
import { bookAt, completes, drumPath, faceAt, quartersFrom, springAt, type Motion } from './drum';

/** Follows the spring from `from` to `goal`: how far it swings past, and when it is there for good. */
const run = (from: Motion, goal: number) => {
  let [past, there] = [0, 0];
  for (let t = 0; t < 2; t += 1 / 120) {
    const { x } = springAt(from, goal, t);
    past = Math.max(past, (x - goal) * Math.sign(goal - from.x));
    if (Math.abs(x - goal) > 0.01) there = t;
  }
  return { past, there };
};

describe('the spring', () => {
  test('one Book on, it swings a little past the face and is there within half a second', () => {
    const { past, there } = run({ x: 0, v: 0 }, 1);
    expect(past).toBeGreaterThan(0.06); // springy: ~8 %, 7° past the face
    expect(past).toBeLessThan(0.1);
    expect(there).toBeGreaterThan(0.2);
    expect(there).toBeLessThan(0.5);
  });

  test('starts where the drum is, at the speed it has', () => {
    const from = { x: 0.4, v: 5 };
    const soon = springAt(from, 1, 0.001);
    expect(springAt(from, 1, 0).x).toBeCloseTo(0.4);
    expect((soon.x - 0.4) / 0.001).toBeCloseTo(5, 0);
  });

  test('after four quick steps it swings no further past than after one', () => {
    let at: Motion = { x: 0, v: 0 };
    for (const goal of [1, 2, 3]) at = springAt(at, goal, 0.1);
    expect(run(at, 4).past).toBeLessThan(run({ x: 0, v: 0 }, 1).past);
  });
});

test('the Shelf goes round, the shorter way', () => {
  expect([-1, 0, 2, 3, 7].map((place) => bookAt(place, 3))).toEqual([2, 0, 2, 0, 1]);
  expect([0, 1, 2].map((book) => quartersFrom(book, 0, 3))).toEqual([0, 1, -1]);
  expect([0, 1, 2].map((book) => quartersFrom(book, 5, 3))).toEqual([1, -1, 0]);
  // of two Books the other comes from where the drum turns to
  expect([0, 0.25, -0.25].map((place) => quartersFrom(1, place, 2))).toEqual([1, 0.75, -0.75]);
});

test('a release goes on past the threshold or on a flick towards the next Book, else it springs back', () => {
  expect(completes(0.1, 0)).toBe(false); // a short drag
  expect(completes(0.4, 0)).toBe(true); // past the threshold
  expect(completes(-0.4, 0)).toBe(true); // either way
  expect(completes(0.1, 2)).toBe(true); // a flick
  expect(completes(-0.1, -2)).toBe(true);
  expect(completes(0.4, -2)).toBe(false); // past the threshold, then flicked back
  expect(completes(0.1, -2)).toBe(false);
});

describe('the drum', () => {
  const closed = { x: 600, y: 300, h: 800 };
  const open = { x: 600, y: 320, h: 500 };
  const scale = ({ transform }: { transform: string }) => Number(/ scale\(([\d.]+)\)/.exec(transform)![1]);
  const angle = ({ transform }: { transform: string }) => Number(/rotateX\((-?[\d.e-]+)deg\)/.exec(transform)![1]);

  test('shows a Book only while its side is turned to the camera', () => {
    const shown = (place: number) => [0, 1, 2].map((book) => faceAt(book, place, [closed, closed, closed]).opacity);
    expect(shown(0)).toEqual([1, 0, 0]);
    expect(shown(0.5)).toEqual([1, 1, 0]);
    expect(shown(0.95)).toEqual([0, 1, 0]);
    expect(shown(-0.5)).toEqual([1, 0, 1]);
  });

  test('goes from the size of a closed Book to that of an open one as it turns', () => {
    const [from, to] = [0, 1].map((book) => faceAt(book, 0.5, [closed, open]));
    expect(from!.transform).toMatch(/^translate\(600px, 310px\)/);
    expect(scale(from!)).toBeCloseTo(650 / 800);
    expect(scale(to!)).toBeCloseTo(650 / 500);
  });

  test('passes the Books on the way, and ends flat on the last', () => {
    const { faces, duration } = drumPath({ x: 0, v: 0 }, 2, [closed, closed, closed]);
    expect(faces[1]!.some((frame) => frame.opacity === 1 && Math.abs(angle(frame)) < 30)).toBe(true);
    expect(faces.map((frames) => frames.at(-1)!.opacity)).toEqual([0, 0, 1]);
    expect(angle(faces[2]!.at(-1)!)).toBeCloseTo(0);
    expect(duration).toBeCloseTo((faces[0]!.length - 1) * (1000 / 120));
  });
});
