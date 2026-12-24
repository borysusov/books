// How a Board looks (#420): the one definition the curl's shaders (shaders.ts, viewer.ts) and the site's CSS (the
// board.css made by its scripts/board-look.mjs) both draw, so one can take over from the other unseen. Lengths are CSS
// px. Every layer is a tone, in [-1, 1]: black (< 0) or white (> 0) at that opacity, mixed in sRGB, as CSS mixes colours.
// No imports: the script reads this file in plain Node.

/** The Board's outer corners, their radius. */
export const CORNER = 6;

/**
 * Where the light comes from: x to the right, y up, z towards the reader. It is the screen's, whichever side the spine is
 * on: a Board with its spine on the right is lit from the top left too.
 */
const LIGHT = [-0.5, 0.7, 0.9] as const;

/**
 * The raised edge: its width, how strongly the shade (`depth`) and the light (`glow`) show, how clear the highlight in
 * the light is, and over what length the light fades out towards the corners where the shade begins. The light can be
 * strong: white hardly shows on a light Cover, and on a dark one it is what shows, as black does not.
 */
export const EDGE = { width: 4.5, depth: 0.85, glow: 1, highlight: 0.5, fade: 20 } as const;

/** The Pages' shadow on the Board: as a CSS `box-shadow`'s blur, and how black it is at the Pages' edge. */
export const PAGES_SHADOW = { blur: 5, black: 0.18 } as const;

/**
 * The spine band's linen: its tile's threads, each 1 CSS px on every screen, how strongly the weave shows, and in how
 * many steps from no tone to a full one (few: the CSS's images hold 16 tones at most).
 */
export const LINEN = { threads: 64, strength: 0.75, steps: 20 } as const;

/**
 * The Joint, the soft dent along a Cover beside its spine: its centre and half its width as shares of the Cover's width,
 * past the lettering printed on a spine band, and how strongly it shows.
 */
export const JOINT = { centre: 0.057, half: 0.0163, strength: 0.2 } as const;

type Vec3 = readonly [number, number, number];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

const light = unit(LIGHT);
/** Half way between the light and the reader's eye: a surface facing it shines. */
const half = unit([light[0], light[1], light[2] + 1]);
const shine = (cos: number) => Math.max(cos, 0) ** 60;

/** How far (x, y) lies inside a w × h Board with round corners, and the way out from there: x right, y down. */
function inside(x: number, y: number, w: number, h: number) {
  const [cx, cy] = [x - w / 2, y - h / 2];
  const [qx, qy] = [Math.abs(cx) - w / 2 + CORNER, Math.abs(cy) - h / 2 + CORNER];
  const depth = CORNER - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
  const [ox, oy] = Math.min(qx, qy) > 0 ? [qx, qy] : qx > qy ? [1, 0] : [0, 1];
  const l = Math.hypot(ox, oy);
  return { depth, out: [(Math.sign(cx) * ox) / l, (Math.sign(cy) * oy) / l] as const };
}

/**
 * How much of the light is left at (x, y): it fades along the top towards the right corner and down the left side towards
 * the bottom one, and is gone at the shaded sides' edge.
 */
function fading(x: number, y: number, w: number, h: number) {
  const t = Math.min(Math.max((Math.min(w - x, h - y) - 2) / (EDGE.fade - 2), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * The raised edge's tone at (x, y) from the top left of a w × h Board. The surface rounds off towards the outline, all
 * the way round: a drawing leaves out the spine's side, where a Board has no edge.
 */
export function relief(x: number, y: number, w: number, h: number): number {
  const { depth, out } = inside(x, y, w, h);
  const t = Math.min(Math.max(1 - depth / EDGE.width, 0), 1);
  const tilt = 1.2 * t * t; // radians, 0 where the Board is flat
  const normal: Vec3 = [out[0] * Math.sin(tilt), -out[1] * Math.sin(tilt), Math.cos(tilt)];
  // the light it gets, 1 on the flat Board; its darkest shade is kept off black
  const lit = Math.max(1 + (dot(normal, light) / light[2] - 1) * EDGE.depth, 0.35);
  const gleam = Math.max(shine(dot(normal, half)) - shine(half[2]), 0) * EDGE.highlight;
  const shade = Math.min(lit, 1) ** (1 / 2.2) - 1;
  return shade + (EDGE.glow * Math.max(lit - 1, 0) + gleam) * fading(x, y, w, h);
}

/** `edgeImage`'s cut: this much at each side holds the corners and the light's fade, the rest between is stretched. */
export const EDGE_SLICE = EDGE.fade;
/** `edgeImage`'s side, CSS px. */
export const EDGE_IMAGE = 2 * EDGE_SLICE + 2;

/**
 * The raised edge as one small picture to cut in nine (CSS's `border-image`), `scale` px to a CSS px: tones, row by row,
 * for all four sides. Nothing outside the round corners.
 */
export function edgeImage(scale: number): { size: number; tones: Float32Array } {
  const size = EDGE_IMAGE * scale;
  const tones = new Float32Array(size * size);
  for (let i = 0; i < tones.length; i++) {
    const [x, y] = [((i % size) + 0.5) / scale, (Math.floor(i / size) + 0.5) / scale];
    const { depth } = inside(x, y, EDGE_IMAGE, EDGE_IMAGE);
    const covered = Math.min(Math.max(depth * scale + 0.5, 0), 1); // how much of the px the Board fills
    tones[i] = covered * relief(x, y, EDGE_IMAGE, EDGE_IMAGE);
  }
  return { size, tones };
}

/**
 * The Joint's tone at `x` from the spine, a share of the Cover's width, < 0 left of the spine: its side towards the light
 * is in the shade. The curl's shader has the same formula.
 */
export function joint(x: number): number {
  const u = (Math.abs(x) - JOINT.centre) / JOINT.half;
  if (Math.abs(u) >= 1) return 0;
  const tone = Math.sin(Math.PI * u) * Math.sign(x) - 0.25 * (1 + Math.cos(Math.PI * u));
  return JOINT.strength * (tone > 0 ? 0.8 * tone : tone);
}

/**
 * The Joint as a CSS gradient's stops, from left to right: [share of its width, tone]. `side`: right of the spine (1) or
 * left of it (-1).
 */
export const jointStops = (side: 1 | -1, count = 16): [number, number][] =>
  Array.from({ length: count + 1 }, (_, i) => {
    const across = (2 * i) / count - 1;
    return [i / count, joint(side * JOINT.centre + JOINT.half * across)];
  });

/**
 * The linen's tile, `scale` px to a thread: tones, row by row. A plain weave, each thread over the next one and then
 * under it, and uneven: a thread differs from the others in tone, and along its length in tone and in place. It repeats
 * without a seam, and is the same on every call.
 */
export function linenTile(scale: number): { size: number; tones: Float32Array } {
  const n = LINEN.threads;
  const each = <T>(f: () => T) => Array.from({ length: n }, f);
  let seed = 7;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const normal = (sigma: number) =>
    sigma * Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random());
  /** Slow changes along a thread, running on from its end to its start. */
  const slow = (sigma: number) => {
    const raw = each(() => normal(1));
    return raw.map(
      (_, i) => (sigma * [1, 2, 3, 2, 1].reduce((sum, k, j) => sum + k * raw[(i + j - 2 + n) % n]!, 0)) / 4.4,
    );
  };
  // the threads across, then the ones down
  const both = <T>(f: () => T) => [each(f), each(f)] as const;
  const own = both(() => normal(0.1));
  const along = both(() => slow(0.13));
  const shift = both(() => slow(0.09));
  const crossing = each(() => each(() => normal(0.07)));

  const size = n * scale;
  const tones = new Float32Array(size * size);
  // plain loops with no arrays made in them: a new browser runs this once, unoptimised, ahead of the first Opening
  const fine = 2 * scale; // points a thread, two to a px each way
  const from = (i: number) => (i + 0.5) / fine - 0.5; // from the middle of the crossing
  for (let row = 0; row < n; row++)
    for (let column = 0; column < n; column++) {
      const over = (column + row) % 2; // which thread lies on top here: 0 across, 1 down
      const thread = over ? column : row;
      const place = over ? row : column;
      const off = shift[over]![thread]![place]!;
      const uneven = own[over]![thread]! + along[over]![thread]![place]! + crossing[row]![column]!;
      const flat = uneven - 0.76 + (over ? -0.05 : 0.05);
      for (let across = 0; across < scale; across++) {
        const a = from(2 * across) + off;
        const b = from(2 * across + 1) + off;
        const round = Math.sqrt(Math.max(1 - 3.2 * a * a, 0)) + Math.sqrt(Math.max(1 - 3.2 * b * b, 0));
        for (let on = 0; on < scale; on++) {
          const c = from(2 * on);
          const d = from(2 * on + 1);
          const tone = 0.5 * LINEN.strength * ((round * (2 - 1.1 * (c * c + d * d))) / 4 + flat);
          const x = column * scale + (over ? across : on);
          const y = row * scale + (over ? on : across);
          tones[y * size + x] = Math.round(tone * LINEN.steps) / LINEN.steps;
        }
      }
    }
  return { size, tones };
}

/** A tone as 8-bit black and white opacities, one of them 0: what both the PNG and the curl's texture hold. */
export const toneBytes = (tone: number) => {
  const a = Math.round(255 * Math.min(Math.abs(tone), 1));
  return tone < 0 ? ([a, 0] as const) : ([0, a] as const);
};
