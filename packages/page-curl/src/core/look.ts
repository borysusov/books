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

/** A tone as 8-bit black and white opacities, one of them 0: what both the PNG and the curl's texture hold. */
export const toneBytes = (tone: number) => {
  const a = Math.round(255 * Math.min(Math.abs(tone), 1));
  return tone < 0 ? ([a, 0] as const) : ([0, a] as const);
};
