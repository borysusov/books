import { describe, expect, it } from 'vitest';
import {
  anchorAtEdge,
  boardAngle,
  axisFromPointer,
  deformPoint,
  foldDistance,
  reachable,
  solveTheta,
  type Axis,
  type RadiusParams,
  type Spine,
  type Vec2,
} from '../src/core/math';
import { isSettled, stepSpring, type Spring } from '../src/core/spring';

const H = 2.16; // portrait phone page, W = 1
const spine: Spine = { a: { x: 0, y: 0 }, b: { x: 0, y: H } };
const rp: RadiusParams = { k: 0.15, rMin: 0.05, rMax: 0.15, rSoft: 0 };

const axisOrThrow = (g: Vec2, p: Vec2, params = rp): Axis => {
  const a = axisFromPointer(g, p, params, spine);
  if (!a) throw new Error('expected a curl');
  return a;
};

describe('solveTheta', () => {
  it('solves θ − sin θ = c on [0, π]', () => {
    for (const c of [1e-9, 1e-6, 1e-3, 0.1, 0.5, 1, 2, 3, Math.PI - 1e-6]) {
      const th = solveTheta(c);
      expect(th - Math.sin(th)).toBeCloseTo(c, 10);
    }
  });
});

describe('image of G lands on P in xy', () => {
  it('L ≥ πR (the edge has passed over the cylinder)', () => {
    const g = { x: 1, y: 0.8 };
    const p = { x: 0.3, y: 1.0 };
    const a = axisOrThrow(g, p);
    expect(a.l).toBeGreaterThanOrEqual(Math.PI * a.r);
    const img = deformPoint(g, a);
    expect(img.x).toBeCloseTo(p.x, 12);
    expect(img.y).toBeCloseTo(p.y, 12);
    expect(img.z).toBeCloseTo(2 * a.r, 12);
  });

  it('L < πR (the edge is still on the cylinder)', () => {
    const g = { x: 1, y: 1 };
    const p = { x: 0.92, y: 1.03 };
    const a = axisOrThrow(g, p, { ...rp, rMin: 0.1 });
    expect(a.l).toBeLessThan(Math.PI * a.r);
    const img = deformPoint(g, a);
    expect(img.x).toBeCloseTo(p.x, 10);
    expect(img.y).toBeCloseTo(p.y, 10);
    expect(img.z).toBeGreaterThan(0);
    expect(img.z).toBeLessThan(2 * a.r);
  });

  it('holds for random poses that the spine allows', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 500; i++) {
      const g = { x: 0.6 + 0.4 * rnd(), y: H * rnd() };
      const p = { x: g.x - 1.2 * rnd(), y: g.y + (rnd() - 0.5) * 0.8 };
      const a = axisFromPointer(g, p, { ...rp, rSoft: 0.1 }, spine);
      if (!a) continue;
      const q = reachable(g, p, spine); // a pull the spine forbids goes to the nearest pose it allows
      const len = Math.hypot(g.x - q.x, g.y - q.y);
      if (a.l < len - 1e-12) continue; // the radius or the lift floor shortened the pull: the image is on G–q
      const img = deformPoint(g, a);
      expect(img.x).toBeCloseTo(q.x, 9);
      expect(img.y).toBeCloseTo(q.y, 9);
    }
  });
});

describe('deformation', () => {
  const a: Axis = { p0: { x: 0.5, y: 1 }, n: { x: Math.cos(0.3), y: Math.sin(0.3) }, r: 0.1, d: 0, l: 0 };
  const along = (d: number, s = 0.2): Vec2 => ({
    x: a.p0.x + d * a.n.x - s * a.n.y,
    y: a.p0.y + d * a.n.y + s * a.n.x,
  });
  const dist3 = (p: { x: number; y: number; z: number }, q: { x: number; y: number; z: number }) =>
    Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);

  it('is continuous at d = 0 and d = πR', () => {
    for (const d0 of [0, Math.PI * a.r]) {
      const lo = deformPoint(along(d0 - 1e-9), a);
      const hi = deformPoint(along(d0 + 1e-9), a);
      expect(dist3(lo, hi)).toBeLessThan(1e-8);
    }
  });

  it('preserves distances along n (arc length)', () => {
    const steps = 20000;
    const len = 0.9;
    let arc = 0;
    let prev = deformPoint(along(-0.1), a);
    for (let i = 1; i <= steps; i++) {
      const cur = deformPoint(along(-0.1 + (len * i) / steps), a);
      arc += dist3(prev, cur);
      prev = cur;
    }
    expect(arc).toBeCloseTo(len, 6);
  });

  it('keeps distances along the axis (lines parallel to the axis stay rigid)', () => {
    const p = deformPoint(along(0.2, -0.3), a);
    const q = deformPoint(along(0.2, 0.4), a);
    expect(dist3(p, q)).toBeCloseTo(0.7, 12);
  });

  it('tends to a reflection across the perpendicular bisector of G–P as R → 0', () => {
    const g = { x: 1, y: 0.3 };
    const p = { x: 0.2, y: 0.9 };
    const flat = axisOrThrow(g, p, { k: 0, rMin: 0, rMax: 0, rSoft: 0 });
    const tiny = axisOrThrow(g, p, { k: 0, rMin: 1e-7, rMax: 1e-7, rSoft: 0 });
    const m = { x: (g.x + p.x) / 2, y: (g.y + p.y) / 2 };
    const u = { x: g.x - p.x, y: g.y - p.y };
    const ul = Math.hypot(u.x, u.y);
    u.x /= ul;
    u.y /= ul;
    for (const v of [g, { x: 0.95, y: 0.1 }, { x: 0.7, y: 0.8 }, { x: 0.3, y: 0.2 }]) {
      const s = (v.x - m.x) * u.x + (v.y - m.y) * u.y;
      const want = s > 0 ? { x: v.x - 2 * s * u.x, y: v.y - 2 * s * u.y } : v;
      for (const ax of [flat, tiny]) {
        const got = deformPoint(v, ax);
        expect(got.x).toBeCloseTo(want.x, 5);
        expect(got.y).toBeCloseTo(want.y, 5);
        expect(got.z).toBeCloseTo(0, 5);
      }
    }
  });
});

describe('re-anchoring at the far edge', () => {
  it('keeps the pose identical and lets the page flatten without a crease', () => {
    const rpSoft = { ...rp, rSoft: 0.1 };
    for (const [g, p] of [
      [
        { x: 0.5, y: 1 },
        { x: 0.3, y: 1.05 },
      ], // grab in the middle, flap over the top
      [
        { x: 0.9, y: 1 },
        { x: 0.88, y: 1.0 },
      ], // near the edge, still on the cylinder
      [
        { x: 0.95, y: 1.6 },
        { x: 0.6, y: 1.3 },
      ], // diagonal: the top-right corner lies beyond G
    ] as const) {
      const a = axisOrThrow(g, p, rpSoft);
      const re = anchorAtEdge(g, a, 1, H);
      if (!re) throw new Error('expected paper beyond G');
      const b = axisFromPointer(re.g, re.p, rpSoft, spine, 0, a.r);
      if (!b) throw new Error('expected a curl');
      expect(b.r).toBeCloseTo(a.r, 9);
      expect(b.p0.x).toBeCloseTo(a.p0.x, 9);
      expect(b.p0.y).toBeCloseTo(a.p0.y, 9);
      expect(b.n.x).toBeCloseTo(a.n.x, 9);
      // pulled almost all the way back, every corner is (nearly) flat
      const t = 1e-4;
      const near = { x: re.g.x + (re.p.x - re.g.x) * t, y: re.g.y + (re.p.y - re.g.y) * t };
      const c = axisFromPointer(re.g, near, rpSoft, spine, 0, a.r);
      if (!c) continue;
      for (const v of [
        { x: 1, y: 0 },
        { x: 1, y: H },
        { x: 0.5, y: 1 },
      ]) {
        const q = deformPoint(v, c);
        expect(Math.hypot(q.x - v.x, q.y - v.y, q.z)).toBeLessThan(1e-3);
      }
    }
  });
});

describe('spine constraint', () => {
  it('never lifts the spine and never forbids a pure horizontal pull', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 2000; i++) {
      const g = { x: 0.5 + 0.5 * rnd(), y: H * rnd() };
      const p = { x: g.x - 3 * rnd(), y: g.y + (rnd() - 0.5) * 3 };
      const a = axisFromPointer(g, p, { ...rp, rSoft: 0.1 }, spine);
      if (!a) continue;
      for (const s of [spine.a, spine.b]) {
        expect((s.x - a.p0.x) * a.n.x + (s.y - a.p0.y) * a.n.y).toBeLessThanOrEqual(1e-9);
      }
    }
    expect(axisFromPointer({ x: 1, y: 1 }, { x: 0, y: 1 }, rp, spine)).not.toBeNull();
  });

  it("shows why the plan's |P − S| ≤ |G − S| alone is not enough when R > 0", () => {
    // P exactly on the plan's limit circle around S = (0, 0): the bisector passes through S,
    // but the axis sits πR/2 beyond it, so S would be lifted by the cylinder.
    const g = { x: 1, y: 0 };
    const p = { x: Math.cos(2.5), y: Math.sin(2.5) };
    const n = { x: (g.x - p.x) / Math.hypot(g.x - p.x, g.y - p.y), y: (g.y - p.y) / Math.hypot(g.x - p.x, g.y - p.y) };
    const r = 0.1;
    const l = Math.hypot(g.x - p.x, g.y - p.y);
    const d = foldDistance(l, r);
    const dS = (0 - (g.x - d * n.x)) * n.x + (0 - (g.y - d * n.y)) * n.y;
    expect(dS).toBeCloseTo((Math.PI * r) / 2, 9);
    // the generalised constraint shrinks R (and with it the lift) so S stays flat
    const a = axisOrThrow(g, p, { k: 0, rMin: r, rMax: r, rSoft: 0 });
    expect((0 - a.p0.x) * a.n.x + (0 - a.p0.y) * a.n.y).toBeLessThanOrEqual(1e-12);
    expect(a.r).toBeLessThan(r);
  });

  it('reaches the fully turned pose (mirror across the spine) with R → 0', () => {
    const g = { x: 1, y: 1 };
    const a = axisOrThrow(g, { x: -1, y: 1 });
    expect(a.r).toBeCloseTo(0, 12);
    expect(a.p0.x).toBeCloseTo(0, 12);
  });

  // #75: pulled as if tearing, the spine limit squeezed R to 0 and the flap lay at z = 0 over the flat part of its
  // own Sheet, losing the depth test. A 24-bit depth buffer at this camera resolves ~6e-6 page widths.
  it('keeps the flap above the flat part when the spine clamps the radius (tearing pulls)', () => {
    const minR = 1e-4; // gesture.ts MIN_R
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let clamped = 0;
    for (let i = 0; i < 500; i++) {
      // a top or bottom corner pulled towards the spine and beyond, down/up and away
      const top = rnd() < 0.5;
      const g = { x: 1, y: top ? H : 0 };
      const p = { x: -1 + 2.5 * rnd(), y: top ? H - 3 * rnd() : 3 * rnd() };
      const a = axisFromPointer(g, p, rp, spine, minR);
      if (!a) continue;
      clamped++;
      // nearly parallel to the spine the flat part under the flap is a sliver (≤ H·|n.y| wide) and the lift shrinks with it
      if (Math.abs(a.n.y) >= 0.05) expect(2 * a.r).toBeGreaterThan(1e-5);
      // one expect per pose: 500 poses × ~900 points of expect() ran past the 5 s timeout on CI
      let flat = 0;
      for (let x = 0; x <= 1; x += 0.05) {
        for (let y = 0; y <= H; y += 0.05) {
          if ((x - a.p0.x) * a.n.x + (y - a.p0.y) * a.n.y > 1e-9 && !(deformPoint({ x, y }, a).z > 0)) flat++;
        }
      }
      expect(flat).toBe(0);
    }
    expect(clamped).toBeGreaterThan(100);
  });

  it('ends every Turn exactly, from any grab point, with the radius floor on (the #75 lift vanishes there)', () => {
    for (const g of [
      { x: 1, y: 0 },
      { x: 1, y: H },
      { x: 0.6, y: 1 },
      { x: 1, y: 0.3 },
    ]) {
      const a = axisFromPointer(g, { x: -g.x, y: g.y }, rp, spine, 1e-4);
      expect(a?.r).toBe(0);
      expect(a?.p0.x).toBeCloseTo(0, 12);
      expect(deformPoint(g, a!)).toEqual({ x: -g.x, y: g.y, z: 0, t: Math.PI });
    }
  });

  it('never tears the page off the spine: a steep pull bends as far as the spine allows, an outward one not at all', () => {
    const a = axisFromPointer({ x: 1, y: 1 }, { x: 1, y: 0.2 }, rp, spine)!;
    expect(a.l).toBeGreaterThan(0.1);
    for (const s of [spine.a, spine.b]) expect(deformPoint(s, a).z).toBe(0);
    expect(axisFromPointer({ x: 0.8, y: 1 }, { x: 0.95, y: 1 }, rp, spine)).toBeNull();
  });

  it('a steep pull bends continuously as it turns past what the spine allows (#159)', () => {
    const g = { x: 1, y: 0.75 };
    let prev = axisFromPointer(g, { x: 0.9, y: 0.75 }, rp, spine)!;
    for (let i = 1; i <= 60; i++) {
      const a = axisFromPointer(g, { x: 0.9, y: 0.75 + i * 0.005 }, rp, spine)!;
      expect(a).not.toBeNull();
      expect(Math.abs(a.l - prev.l)).toBeLessThan(0.01);
      prev = a;
    }
  });
});

describe('fold distance', () => {
  it('is continuous at L = πR and increasing in R', () => {
    const r = 0.1;
    expect(foldDistance(Math.PI * r - 1e-9, r)).toBeCloseTo(foldDistance(Math.PI * r + 1e-9, r), 7);
    let prev = 0;
    for (let i = 0; i <= 100; i++) {
      const d = foldDistance(0.2, i / 100);
      expect(d).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = d;
    }
  });
});

describe('spring', () => {
  it('settles critically damped without overshoot from rest', () => {
    const s: Spring = { x: { x: 1, y: 0 }, v: { x: 0, y: 0 } };
    const target = { x: -1, y: 0 };
    let t = 0;
    while (!isSettled(s, target) && t < 5) {
      stepSpring(s, target, 16, 1, 1 / 60);
      expect(s.x.x).toBeGreaterThanOrEqual(target.x - 1e-6);
      t += 1 / 60;
    }
    expect(t).toBeLessThan(1.5);
  });
});

describe('boardAngle: the Cover Turns as a stiff board (#161)', () => {
  it('lies flat at 0, stands upright half way, lies flat on the left at 1', () => {
    expect(boardAngle(0)).toBe(0);
    expect(boardAngle(0.5)).toBeCloseTo(Math.PI / 2, 12);
    expect(boardAngle(1)).toBeCloseTo(Math.PI, 12);
  });

  it("keeps the board's edge where a curled Page's edge would be: cos(angle) = 1 − 2u", () => {
    for (const u of [0.1, 0.3, 0.7, 0.9]) expect(Math.cos(boardAngle(u))).toBeCloseTo(1 - 2 * u, 12);
  });

  it('lands as fast as the Turn: near both ends the angle is proportional to what is left of it (#186)', () => {
    // acos(1 − 2u) ≈ 2√u: at the spring's tail the board stood up long after the Turn had all but ended, then snapped
    for (const u of [1e-2, 1e-4, 1e-6, 1e-8]) {
      expect(boardAngle(u) / u).toBeLessThan(20);
      expect((Math.PI - boardAngle(1 - u)) / u).toBeLessThan(20);
    }
    // continuous where the ends join the middle
    for (const u of [0.02, 0.98]) expect(Math.abs(boardAngle(u + 1e-9) - boardAngle(u - 1e-9))).toBeLessThan(1e-6);
  });
});
