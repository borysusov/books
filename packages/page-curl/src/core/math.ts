// Pure page-curl maths. The vertex shader in shaders.ts mirrors deformPoint() line by line.
//
// Sheet coordinates: the page lies in z = 0, the spine is the segment S1–S2 (x = 0 for both
// layouts), the page extends towards +x. Units are page widths (W = 1).

export type Vec2 = { x: number; y: number };
export type Vec3 = { x: number; y: number; z: number };

/** Curl axis: line through p0 with unit normal n (pointing to the lifted part), cylinder radius r. */
export type Axis = {
  p0: Vec2;
  n: Vec2;
  r: number;
  /** distance from the axis to the grab point G along n */
  d: number;
  /** effective |G − P| after the spine constraint */
  l: number;
};

export type RadiusParams = {
  /** R = clamp(k·L, rMin, rMax) · min(1, L / rSoft) */
  k: number;
  rMin: number;
  rMax: number;
  /** below this L the radius shrinks linearly to 0, so a drag starts without a pop (0 = off) */
  rSoft: number;
};

export type Spine = { a: Vec2; b: Vec2 };

const PI = Math.PI;

/** Solve θ − sin θ = c for θ ∈ [0, π] (Newton's method; f is convex and increasing on (0, π)). */
export function solveTheta(c: number): number {
  if (c <= 0) return 0;
  if (c >= PI) return PI;
  let th = Math.min(Math.cbrt(6 * c), PI);
  for (let i = 0; i < 12; i++) {
    const f = th - Math.sin(th) - c;
    const df = 1 - Math.cos(th);
    if (df < 1e-12) break;
    const next = Math.min(Math.max(th - f / df, 0), PI);
    if (Math.abs(next - th) < 1e-14) {
      th = next;
      break;
    }
    th = next;
  }
  return th;
}

/** Distance D from the grab point to the axis such that the image of G lands at distance L back. */
export function foldDistance(l: number, r: number): number {
  if (r <= 0) return l / 2;
  if (l >= PI * r) return (l + PI * r) / 2;
  return r * solveTheta(l / r);
}

export function radiusFor(l: number, p: RadiusParams): number {
  const base = Math.min(Math.max(p.k * l, p.rMin), p.rMax);
  return p.rSoft > 0 ? base * Math.min(1, l / p.rSoft) : base;
}

const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y;
const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });

/**
 * Spine constraint. The spine stays flat iff d(S) ≤ 0 for both spine ends, i.e.
 * dot(G − S, n) ≥ D(L, R). With R = 0 this is |P − S| ≤ |G − S| (the plan's rule); with R > 0
 * the axis sits πR/2 beyond the bisector, so the plan's rule alone lets the spine lift.
 * Returns Lmax = 2·min dot(G − S, n): the largest L reachable at R = 0 (≤ 0: no curl possible).
 */
export function spineLimit(g: Vec2, n: Vec2, spine: Spine): number {
  return 2 * Math.min(dot(sub(g, spine.a), n), dot(sub(g, spine.b), n));
}

/** Largest R ≤ rWanted with foldDistance(l, R) ≤ lMax / 2 (foldDistance is increasing in R). */
export function clampRadiusToSpine(l: number, rWanted: number, lMax: number): number {
  const half = lMax / 2;
  if (foldDistance(l, rWanted) <= half) return rWanted;
  if (l >= half) return Math.max(0, Math.min(rWanted, (lMax - l) / PI));
  let lo = 0;
  let hi = rWanted;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (foldDistance(l, mid) <= half) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Clamp the pull length to what the spine allows; null when the page cannot curl this way. */
export function clampToSpine(g: Vec2, n: Vec2, l: number, spine: Spine): { l: number; lMax: number } | null {
  const lMax = spineLimit(g, n, spine);
  if (lMax <= 1e-9) return null;
  return { l: Math.min(l, lMax), lMax };
}

/**
 * The image of G nearest to P that keeps the spine flat: |P − S| ≤ |G − S| for both spine ends (the plan's rule),
 * the lens where two discs meet. A pull outside it used to be cut back along its own direction, which drops a steep
 * pull to flat at once and back: an edge grab moved up and down flapped between flat and a tilted flap (#159). The
 * nearest point moves with the pointer, so the pose does too.
 */
export function reachable(g: Vec2, p: Vec2, spine: Spine): Vec2 {
  const { a, b } = spine;
  const ra = Math.hypot(g.x - a.x, g.y - a.y);
  const rb = Math.hypot(g.x - b.x, g.y - b.y);
  const inA = (q: Vec2) => Math.hypot(q.x - a.x, q.y - a.y) <= ra * (1 + 1e-12);
  const inB = (q: Vec2) => Math.hypot(q.x - b.x, q.y - b.y) <= rb * (1 + 1e-12);
  if (inA(p) && inB(p)) return p;
  const onto = (c: Vec2, r: number): Vec2 => {
    const l = Math.hypot(p.x - c.x, p.y - c.y);
    return l < 1e-12 ? p : { x: c.x + ((p.x - c.x) * r) / l, y: c.y + ((p.y - c.y) * r) / l };
  };
  const pa = onto(a, ra);
  if (inB(pa)) return pa;
  const pb = onto(b, rb);
  if (inA(pb)) return pb;
  // otherwise a tip of the lens: G itself or its mirror across the spine
  const u = { x: b.x - a.x, y: b.y - a.y };
  const k = (2 * ((g.x - a.x) * u.x + (g.y - a.y) * u.y)) / (u.x * u.x + u.y * u.y);
  const m = { x: 2 * a.x + k * u.x - g.x, y: 2 * a.y + k * u.y - g.y };
  return Math.hypot(p.x - g.x, p.y - g.y) <= Math.hypot(p.x - m.x, p.y - m.y) ? g : m;
}

/**
 * Axis from the grab point G and the pointer P (both in the page plane), so that the image of G
 * lands on P. Returns null for "no curl" (P == G or a direction the spine forbids).
 */
export function axisFromPointer(
  g: Vec2,
  pointer: Vec2,
  rp: RadiusParams,
  spine: Spine,
  minR = 0,
  maxR = Infinity,
): Axis | null {
  const p = reachable(g, pointer, spine);
  const dx = g.x - p.x;
  const dy = g.y - p.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  const n = { x: dx / len, y: dy / len };
  const c = clampToSpine(g, n, len, spine);
  if (!c) return null;
  // At the spine limit R is 0 and the flap lies flat at z = 0. A fold tilted to the spine (a corner pulled as if
  // tearing, #75) puts it over the flat part of its own Sheet, where it would lose the depth test: stop the pull
  // π·lift short of the limit so the floor below keeps R ≥ lift. A fold parallel to the spine has no flat part
  // to cover (the end of every Turn), so lift → 0 with the tilt and that frame stays exact.
  const tilt = Math.abs(dot(sub(spine.b, spine.a), n)); // the flat part's width along n at the limit
  const lift = Math.min(minR, tilt, c.lMax / (2 * PI));
  const l = Math.min(c.l, c.lMax - PI * lift);
  let r = clampRadiusToSpine(l, Math.min(radiusFor(l, rp), maxR), c.lMax);
  // The floor keeps the flap off the page plane, but it must vanish at both ends of a turn (L → 0 and
  // the spine limit) so the last frame is exact: never above L, never above what the spine allows.
  r = Math.max(r, clampRadiusToSpine(l, Math.min(minR, l), c.lMax));
  const d = foldDistance(l, r);
  return { p0: { x: g.x - d * n.x, y: g.y - d * n.y }, n, r, d, l };
}

/** Local radius with the optional cone: R varies linearly along the axis, R(G's line) = R. */
export function localRadius(v: Vec2, axis: Axis, taper: number, g: Vec2, pageH: number): number {
  if (taper === 0) return axis.r;
  const s = (-(v.x - g.x) * axis.n.y + (v.y - g.y) * axis.n.x) / pageH;
  return axis.r * Math.max(0, 1 + taper * s);
}

/** Cylinder curl with arc length preserved. Mirrors the vertex shader. */
export function deformPoint(v: Vec2, axis: Axis, r = axis.r): Vec3 & { t: number } {
  const { p0, n } = axis;
  const d = (v.x - p0.x) * n.x + (v.y - p0.y) * n.y;
  if (d <= 0) return { x: v.x, y: v.y, z: 0, t: 0 };
  if (r <= 0) return { x: v.x - 2 * d * n.x, y: v.y - 2 * d * n.y, z: 0, t: PI };
  if (d < PI * r) {
    const t = d / r;
    const s = -d + r * Math.sin(t);
    return { x: v.x + s * n.x, y: v.y + s * n.y, z: r * (1 - Math.cos(t)), t };
  }
  const s = PI * r - 2 * d;
  return { x: v.x + s * n.x, y: v.y + s * n.y, z: 2 * r, t: PI };
}

/** Front-face normal at curl angle t (back face is the negation). */
export function curlNormal(t: number, n: Vec2): Vec3 {
  return { x: -Math.sin(t) * n.x, y: -Math.sin(t) * n.y, z: Math.cos(t) };
}

/**
 * Re-anchor a pose at the far edge of the page. Paper beyond the grab point G is folded around the
 * cylinder; when R → 0 as the page flattens, that strip would stay creased until the very last
 * frame. Moving the anchor to E = G + e·n (e: how far the page reaches beyond G along n) with P set
 * to E's current image gives exactly the same pose, but nothing lies beyond the new anchor, so the
 * page unrolls cleanly as P → E. Returns null when no paper lies beyond G. The Sheet is `w` wide from the spine;
 * `board`: the Cover's Board reaches that far past the Page above and below, and its corners are the Sheet's (#186).
 */
export function anchorAtEdge(g: Vec2, axis: Axis, w: number, pageH: number, board = 0): { g: Vec2; p: Vec2 } | null {
  const { n } = axis;
  const [x1, y0, y1] = [w, -board, pageH + board];
  let e = 0;
  for (const c of [
    { x: 0, y: y0 },
    { x: x1, y: y0 },
    { x: 0, y: y1 },
    { x: x1, y: y1 },
  ]) {
    e = Math.max(e, (c.x - g.x) * n.x + (c.y - g.y) * n.y);
  }
  if (e < 1e-9) return null;
  const edge = { x: g.x + e * n.x, y: g.y + e * n.y };
  const img = deformPoint(edge, axis);
  return { g: edge, p: { x: img.x, y: img.y } };
}

/**
 * The Cover Turns as a stiff board (#161): a flat rotation about the spine, no curl. Its angle at turn progress u
 * (0 flat on the right, 1 flat on the left) puts its outer edge where a curled Page's edge lies, cos θ = 1 − 2u, so a
 * drag holds the edge under the finger as it does a Page's. Within BOARD_END of either end the angle is linear in u:
 * acos(1 − 2u) ≈ 2√u there, so on the spring's tail the board stood a little up for a second after the Turn had all
 * but ended, then snapped flat (#186). Linear, it lands with the spring; the edge strays from the finger by < 0.01 W.
 */
const BOARD_END = 0.02;
export function boardAngle(u: number): number {
  const a = (v: number) => Math.acos(Math.min(1, Math.max(-1, 1 - 2 * v)));
  if (u < BOARD_END) return (a(BOARD_END) * Math.max(0, u)) / BOARD_END;
  if (u > 1 - BOARD_END) return Math.PI - ((Math.PI - a(1 - BOARD_END)) * Math.max(0, 1 - u)) / BOARD_END;
  return a(u);
}
