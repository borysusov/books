import sharp from 'sharp';
import { hex } from './colour.ts';

// What a Print PDF leaves along the edges of a picture that is not the art's own: a dark frame, or a hair of white paper.

/**
 * A thin line of another colour along one edge of a Page (#410): on a phone it is the Book's edge, where it shows.
 * `width` in px of the Original; `paper`: a hair of white paper past the end of the printed art, which the fold hides
 * in the printed Book.
 */
export type EdgeLine = { side: 'left' | 'right' | 'top' | 'bottom'; width: number; colour: string; paper: boolean };

/**
 * `original` without a dark frame (#296) and without a hair of paper past the art (#410): the cleaned `image`, what was
 * done to it, and the thin `lines` found, the paper ones first.
 */
export async function cleanEdges(original: Buffer) {
  const unframed = await withoutEdgeFrame(original);
  const image = unframed ?? original;
  const lines = await edgeLines(image);
  const paper = lines.filter((l) => l.paper);
  if (!paper.length) return { image, unframed: !!unframed, filled: false, lines };
  const filled = await fillEdges(image, paper);
  // looked at again: what lay behind the paper is at the edge now
  const behind = (await edgeLines(filled)).map((l) => ({ ...l, paper: false }));
  return { image: filled, unframed: !!unframed, filled: true, lines: [...paper, ...behind] };
}

/**
 * The original with a thin dark frame drawn right round its edge (a layout leftover in a Print PDF, #296) painted over
 * by the paper just inside it, as a lossless PNG; none when there is no such frame. A frame is every pixel of the outer
 * rings dark, at most 1% of the short side thick: a page dark all over, or dark art at only some edges, is no frame.
 */
async function withoutEdgeFrame(original: Buffer): Promise<Buffer | undefined> {
  const img = sharp(original, { limitInputPixels: 50_000_000 }).autoOrient();
  const { data, info } = await img.clone().removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const dark = (x: number, y: number) => data[y * W + x]! < 80;
  const ringDark = (t: number) => {
    for (let x = t; x < W - t; x++) if (!dark(x, t) || !dark(x, H - 1 - t)) return false;
    for (let y = t; y < H - t; y++) if (!dark(t, y) || !dark(W - 1 - t, y)) return false;
    return true;
  };
  const max = Math.ceil(0.01 * Math.min(W, H));
  let t = 0;
  while (t < max && ringDark(t)) t++;
  if (t === 0 || t === max) return undefined;
  return paintEdges(original, { left: t, right: t, top: t, bottom: t });
}

/**
 * The thin lines along the edges of `image`: at least 98% of each row or column in one colour, at most 1% of the short
 * side thick, and right past it art of another colour along at least 10% of the edge. A wider band is the art's own.
 */
async function edgeLines(image: Buffer): Promise<EdgeLine[]> {
  const { data, info } = await sharp(image, { limitInputPixels: 50_000_000 })
    .autoOrient()
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const max = Math.ceil(0.01 * Math.min(W, H));
  // the pixel `i` along the edge, `t` in from it
  const sides = {
    left: { length: H, at: (i: number, t: number) => i * W + t },
    right: { length: H, at: (i: number, t: number) => i * W + W - 1 - t },
    top: { length: W, at: (i: number, t: number) => t * W + i },
    bottom: { length: W, at: (i: number, t: number) => (H - 1 - t) * W + i },
  };
  const lines: EdgeLine[] = [];
  for (const [side, { length, at }] of Object.entries(sides) as [EdgeLine['side'], typeof sides.left][]) {
    const channel = (i: number, t: number, c: number) => data[at(i, t) * 3 + c]!;
    const median = (c: number) => Uint8Array.from({ length }, (_, i) => channel(i, 0, c)).sort()[length >> 1]!;
    const colour = [0, 1, 2].map(median);
    /** The share of the row or column `t` in from the edge that is not in the line's colour. */
    const other = (t: number) => {
      let n = 0;
      for (let i = 0; i < length; i++) if (colour.some((v, c) => Math.abs(channel(i, t, c) - v) > 12)) n++;
      return n / length;
    };
    let width = 0;
    while (width <= max && other(width) <= 0.02) width++;
    // the px at `width` may be half line, half art: the art is looked for past it
    if (width === 0 || width > max || other(width + 1) < 0.1) continue;
    const paper = width <= Math.ceil(0.003 * Math.min(W, H)) && colour.every((v) => v >= 250);
    lines.push({ side, width, colour: hex(colour), paper });
  }
  return lines;
}

/** `image` with `lines`, and the px half line, half art past each, painted over by the art beside them, as a lossless PNG. */
const fillEdges = (image: Buffer, lines: EdgeLine[]) =>
  paintEdges(image, Object.fromEntries(lines.map((l) => [l.side, l.width + 1])));

/** `image` with this many px at each side painted over by the row or column just inside them, as a lossless PNG. */
async function paintEdges(
  image: Buffer,
  { left = 0, right = 0, top = 0, bottom = 0 }: Partial<Record<EdgeLine['side'], number>>,
): Promise<Buffer> {
  const img = sharp(image, { limitInputPixels: 50_000_000 }).autoOrient();
  const { width: W, height: H } = (await img.metadata()).autoOrient;
  return img
    .extract({ left, top, width: W - left - right, height: H - top - bottom })
    .extend({ top, bottom, left, right, extendWith: 'copy' })
    .png({ compressionLevel: 0 })
    .toBuffer();
}
