import { describe, expect, it } from 'vitest';
import {
  CORNER,
  EDGE,
  EDGE_SLICE,
  JOINT,
  LINEN,
  edgeImage,
  joint,
  jointStops,
  linenTile,
  relief,
} from '../src/core/look';

// a Board 100 × 140 CSS px; its four sides are raised, a drawing leaves out the spine's
const W = 100;
const H = 140;
const at = (x: number, y: number) => relief(x, y, W, H);
/** Points across the raised edge, CSS px in from the Board's outline: its very rim faces away from the light, by a tone of 0.01. */
const across = [0.5, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75];

describe('the raised edge (#422)', () => {
  it('is light at the top and left, dark at the bottom and right', () => {
    for (const d of across) {
      expect(at(W / 2, d), `top, ${d} px in`).toBeGreaterThan(0);
      expect(at(d, H / 2), `left, ${d} px in`).toBeGreaterThan(0);
      expect(at(W / 2, H - d), `bottom, ${d} px in`).toBeLessThan(0);
      expect(at(W - d, H / 2), `right, ${d} px in`).toBeLessThan(0);
    }
  });

  it('has no tone inside the Board past its width', () => {
    for (let x = EDGE.width; x <= W - EDGE.width; x += 0.5)
      for (const y of [EDGE.width, H / 2, H - EDGE.width]) {
        const corner = Math.min(x, W - x) < CORNER && y !== H / 2; // there the edge runs round it
        if (!corner) expect(at(x, y), `${x}, ${y}`).toBeCloseTo(0, 10);
      }
  });

  /** Along the outline, `d` px in from it: the top side's right part, the corner, the right side's top part, 0.25 px apart. */
  const roundCorner = (d: number) => {
    const r = CORNER - d;
    const steps = (length: number) => Array.from({ length: length * 4 }, (_, i) => i / 4);
    return [
      ...steps(30).map((s) => at(W - CORNER - 30 + s, d)),
      ...steps(Math.ceil((r * Math.PI) / 2)).map((s) =>
        at(W - CORNER + r * Math.sin(s / r), CORNER - r * Math.cos(s / r)),
      ),
      ...steps(30).map((s) => at(W - d, CORNER + s)),
    ];
  };

  it('fades its light out towards the corner where the shade begins, with no abrupt end', () => {
    for (const d of [1, 2, 2.5, 3]) {
      const tones = roundCorner(d);
      const most = at(W / 2, d);
      expect(tones[0], `${d} px in: whole before it fades`).toBeCloseTo(most, 6);
      const light = tones.slice(
        0,
        tones.findIndex((t) => t <= 0),
      );
      const fading = light.filter((t) => t < 0.95 * most && t > 0.05 * most).length / 4;
      expect(fading, `${d} px in: the light fades over this many px`).toBeGreaterThan(8);
      for (let i = 1; i < light.length; i++) {
        expect(light[i]!, `${d} px in: only ever less light`).toBeLessThanOrEqual(light[i - 1]! + 1e-9);
        expect(light[i - 1]! - light[i]!, `${d} px in: a step`).toBeLessThan(0.06 * most);
      }
    }
  });

  it('runs on round a corner without a step', () => {
    const tones = roundCorner(2);
    for (let i = 1; i < tones.length; i++) expect(Math.abs(tones[i]! - tones[i - 1]!)).toBeLessThan(0.03);
  });

  it('shows on a dark Cover, whose light side is all that can show, and hardly on a light one', () => {
    // how much lighter the brightest line along the top makes a grey, 0 to 1 in sRGB
    const lighter = (grey: number) => Math.max(...across.map((d) => at(W / 2, d))) * (1 - grey);
    expect(lighter(0.15)).toBeGreaterThan(0.2);
    expect(lighter(0.9)).toBeLessThan(0.03);
  });
});

describe('its image, cut in nine', () => {
  for (const scale of [1, 2, 3])
    it(`holds the whole edge outside its middle, at ${scale}x`, () => {
      const { size, tones } = edgeImage(scale);
      const tone = (x: number, y: number) => tones[y * size + x]!;
      const mid = Math.floor(size / 2);
      expect(size).toBe((2 * EDGE_SLICE + 2) * scale);
      // the parts stretched along a side are the same all along it, and the middle is empty
      for (let i = 0; i < EDGE_SLICE * scale; i++)
        for (let j = EDGE_SLICE * scale; j < size - EDGE_SLICE * scale; j++) {
          expect(tone(j, i)).toBe(tone(mid, i));
          expect(tone(i, j)).toBe(tone(i, mid));
          expect(tone(j, j)).toBeCloseTo(0, 10);
        }
      // what the sides show is the Board's own relief
      expect(tone(mid, scale)).toBeCloseTo(at(W / 2, 1 + 0.5 / scale), 6);
      expect(tone(size - 1 - scale, mid)).toBeCloseTo(at(W - 1 - 0.5 / scale, H / 2), 6);
      expect(tone(size - 1, 0)).toBeCloseTo(0, 10); // outside the round corner
    });
});

describe('the Joint (#423)', () => {
  const [from, to] = [JOINT.centre - JOINT.half, JOINT.centre + JOINT.half];

  it('has no tone outside its own width, and comes in and goes out without a step', () => {
    for (let x = 0; x <= 1; x += 0.001)
      if (x <= from || x >= to) for (const side of [x, -x]) expect(joint(side), `${side}`).toBeCloseTo(0, 10);
    const step = JOINT.half / 100;
    for (const side of [1, -1])
      for (let x = from - 5 * step; x <= to + 5 * step; x += step)
        expect(Math.abs(joint(side * (x + step)) - joint(side * x))).toBeLessThan(0.05 * JOINT.strength);
  });

  it('is a dent lit from the left either side of the spine: its left wall dark, its right one light', () => {
    for (const middle of [JOINT.centre, -JOINT.centre]) {
      expect(joint(middle - JOINT.half / 2)).toBeLessThan(-0.05);
      expect(joint(middle + JOINT.half / 2)).toBeGreaterThan(0.05);
    }
  });

  it('is the same between the stops of its CSS gradient, within 2 of 255', () => {
    for (const side of [1, -1] as const) {
      const stops = jointStops(side);
      expect(stops[0]).toEqual([0, expect.closeTo(0, 10)]);
      expect(stops.at(-1)).toEqual([1, expect.closeTo(0, 10)]);
      for (let i = 1; i < stops.length; i++) {
        const [[a, before], [b, after]] = [stops[i - 1]!, stops[i]!];
        const x = side * JOINT.centre + JOINT.half * (a + b - 1); // half way between the two
        expect(Math.abs((before + after) / 2 - joint(x))).toBeLessThan(2 / 255);
      }
    }
  });
});

describe('the linen (#423)', () => {
  for (const scale of [1, 2, 3])
    it(`repeats without a seam, at ${scale}x`, () => {
      const { size, tones } = linenTile(scale);
      expect(size).toBe(LINEN.threads * scale);
      const tone = (x: number, y: number) => tones[(y % size) * size + (x % size)]!;
      /** How far the px on each side of a line between two threads are apart, all along it. */
      const off = (at: number, down: boolean) => {
        let sum = 0;
        for (let i = 0; i < size; i++)
          sum += Math.abs(down ? tone(at, i) - tone(at - 1, i) : tone(i, at) - tone(i, at - 1));
        return sum / size;
      };
      for (const down of [true, false]) {
        const inside = Array.from({ length: LINEN.threads - 1 }, (_, i) => off((i + 1) * scale, down));
        const seam = off(size, down); // the tile's last px and the next one's first
        expect(seam).toBeLessThanOrEqual(Math.max(...inside));
        expect(seam).toBeGreaterThanOrEqual(Math.min(...inside));
      }
    });

  for (const scale of [1, 2, 3])
    it(`keeps the band's colour on average, and is uneven, at ${scale}x`, () => {
      const { size, tones } = linenTile(scale);
      const average = (t: ArrayLike<number>) => Array.from(t).reduce((a, b) => a + b, 0) / t.length;
      expect(Math.abs(average(tones))).toBeLessThan(0.03);
      // two threads across that lie the same way differ: no printed grid
      const row = (y: number) => tones.subarray(y * scale * size, (y * scale + 1) * size);
      const two = Array.from({ length: LINEN.threads - 2 }, (_, y) => Math.abs(average(row(y)) - average(row(y + 2))));
      expect(average(two)).toBeGreaterThan(0.01);
      expect(linenTile(scale).tones).toEqual(tones); // the same on every call
    });
});
