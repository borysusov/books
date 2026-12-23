import { describe, expect, it } from 'vitest';
import { CORNER, EDGE, EDGE_SLICE, edgeImage, relief } from '../src/core/look';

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

  it('runs on round a corner without a step', () => {
    // along the arc from the top side to the right one, 2 px in from the outline
    const r = CORNER - 2;
    const arc = Array.from({ length: 91 }, (_, deg) => {
      const a = (deg * Math.PI) / 180;
      return at(W - CORNER + r * Math.sin(a), CORNER - r * Math.cos(a));
    });
    expect(arc[0]).toBeCloseTo(at(W / 2, 2), 6);
    expect(arc[90]).toBeCloseTo(at(W - 2, H / 2), 6);
    for (let i = 1; i < arc.length; i++) expect(Math.abs(arc[i]! - arc[i - 1]!)).toBeLessThan(0.02);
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
