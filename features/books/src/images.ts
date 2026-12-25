import { createHash } from 'node:crypto';
import sharp, { type Region, type ResizeOptions } from 'sharp';
import { hex, rgb } from './colour.ts';
import { SIZES, THUMB_WIDTHS, WIDE_THUMB_WIDTH, type Crop, type PageImage } from './manifest.ts';
import type { Storage } from './storage.ts';

// The image pipeline (docs/plan.md, "Image pipeline"): web copies at long side 1024/2048/4096 without
// upscaling, AVIF + WebP in sRGB, named by a hash of the original, plus a 16 px WebP blur placeholder.
// A Cover also gets Shelf thumbnails 256 and 512 px wide, and 768 when its smallest viewer copy is wider. A copy already in the store is not made again:
// names are content hashes, so an existing file is the same copy. A Paper tint is multiplied into every copy and the
// hash, so a tinted copy never takes an untinted one's name; an untinted Book keeps the hash of its original alone.

sharp.concurrency(1);
sharp.cache(false);

type Variant = PageImage['variants'][number];

/**
 * Cut the web copies of one original, put the missing ones in the public store, return the manifest entry.
 * `thumbs` (the Cover) adds the Shelf thumbnails; `tint` (`#rrggbb`) multiplies every copy, so white becomes it and black stays black.
 * `onEdgeLine` hears of each thin line of another colour along an edge (`EdgeLine`): paper is filled, any other is left in the copies.
 */
export async function processImage(
  original: Buffer,
  opts: {
    id: string;
    slug: string;
    store: Storage;
    thumbs?: boolean;
    /** A Page: also what a phone needs, the `bars` of each of these Crops and its `sides`. */
    phone?: Pick<Crop, 'from' | 'to'>[];
    tint?: string;
    onEdgeLine?: (line: EdgeLine) => void;
  },
): Promise<PageImage> {
  const unframed = await withoutEdgeFrame(original);
  const lines = await edgeLines(unframed ?? original);
  const paper = lines.filter((l) => l.paper);
  const filled = paper.length ? await fillEdges(unframed ?? original, paper) : undefined;
  // looked at again once filled: what lay behind the paper is at the edge now
  const left = filled ? (await edgeLines(filled)).map((l) => ({ ...l, paper: false })) : lines;
  for (const line of filled ? [...paper, ...left] : left) opts.onEdgeLine?.(line);
  const sha = createHash('sha256').update(original);
  if (opts.tint) sha.update(opts.tint);
  if (unframed) sha.update('no edge frame'); // a new name, so the framed copy already in the store is not kept
  if (filled) sha.update('edge filled'); // likewise
  const hash = sha.digest('hex').slice(0, 16);
  const base = sharp(filled ?? unframed ?? original, { limitInputPixels: 50_000_000 }).autoOrient();
  if (opts.tint)
    base.toColourspace('srgb').linear(
      rgb(opts.tint).map((c) => c / 255),
      [0, 0, 0],
    );
  const { width: w, height: h } = (await base.metadata()).autoOrient;
  const long = Math.max(w, h);

  const copy = async (name: string, resize: ResizeOptions): Promise<Variant> => {
    const key = `books/${opts.slug}/${hash}-${name}`;
    const paths = { avif: `/${key}.avif`, webp: `/${key}.webp` };
    const [webp, avif] = await Promise.all([opts.store.get(`${key}.webp`), opts.store.get(`${key}.avif`)]);
    if (webp && avif) {
      const m = await sharp(webp).metadata();
      return { w: m.width, h: m.height, ...paths };
    }
    const r = base
      .clone()
      .resize({ ...resize, withoutEnlargement: true })
      .toColourspace('srgb');
    const out = await r.clone().webp({ quality: 88 }).toBuffer({ resolveWithObject: true });
    await opts.store.put(`${key}.webp`, out.data);
    await opts.store.put(`${key}.avif`, await r.clone().avif({ quality: 55 }).toBuffer());
    return { w: out.info.width, h: out.info.height, ...paths };
  };

  // Sizes above the original are skipped; an original smaller than 1024 gets one copy at its own size.
  const variants = [];
  for (const s of SIZES.filter((s, i) => i === 0 || s <= long))
    variants.push(await copy(`${s}`, { width: s, height: s, fit: 'inside' }));
  const thumbs = [];
  const widths = [...THUMB_WIDTHS, ...(variants[0]!.w > WIDE_THUMB_WIDTH ? [WIDE_THUMB_WIDTH] : [])];
  if (opts.thumbs) for (const s of widths) thumbs.push(await copy(`${s}w`, { width: s }));

  const small = opts.phone && (await base.clone().resize(512, 512, { fit: 'inside' }).png().toBuffer());

  const blur = await base
    .clone()
    .resize({ width: 16, height: 16, fit: 'inside' })
    .toColourspace('srgb')
    .webp()
    .toBuffer();
  return {
    id: opts.id,
    hash,
    w,
    h,
    variants,
    ...(opts.thumbs && { thumbs }),
    ...(small && { bars: await barColours(small, opts.phone!), sides: await sideColours(small) }),
    blurDataURL: `data:image/webp;base64,${blur.toString('base64')}`,
  };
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
 * A thin line of another colour along one edge of a Page (#410): on a phone it is the Book's edge, where it shows.
 * `width` in px of the Original; `paper`: a hair of white paper past the end of the printed art, which the fold hides
 * in the printed Book.
 */
export type EdgeLine = { side: 'left' | 'right' | 'top' | 'bottom'; width: number; colour: string; paper: boolean };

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

/** `colour` multiplied by `tint`, both `#rrggbb`: a colour of an image as the Paper tint shows it. */
export const multiply = (colour: string, tint: string) => hex(rgb(colour).map((c, i) => (c * rgb(tint)[i]!) / 255));

/** How much of a Page counts as its edge, for the colour beside it on a phone: a share of its side there. */
const BAND = 0.06;

/** The main colour along the top and the bottom of each Crop of a Page: a phone's strips and Safari's bars take them. */
async function barColours(image: Buffer, crops: Pick<Crop, 'from' | 'to'>[]): Promise<[string, string][]> {
  const { width: W, height: H } = await sharp(image).metadata();
  const height = Math.ceil(BAND * H);
  const out: [string, string][] = [];
  for (const { from, to } of crops) {
    const left = Math.max(0, Math.floor(from * W));
    const width = Math.max(1, Math.min(W, Math.ceil(to * W)) - left);
    const band = (top: number) => partColour(image, { left, top, width, height });
    out.push([await band(0), await band(H - height)]);
  }
  return out;
}

/** The main colour along the left and the right side of a Page: a phone on its side carries them on beside it. */
async function sideColours(image: Buffer): Promise<[string, string]> {
  const { width: W, height } = await sharp(image).metadata();
  const width = Math.ceil(BAND * W);
  const band = (left: number) => partColour(image, { left, top: 0, width, height });
  return [await band(0), await band(W - width)];
}

/** The main colour of a part of `image`, close enough to lie beside it: the mean of the pixels near `mainColour`'s step of 16. */
async function partColour(image: Buffer, part: Region): Promise<string> {
  const cut = await sharp(image).extract(part).removeAlpha().png().toBuffer();
  const main = rgb(await mainColour(cut));
  const data = await sharp(cut).toColourspace('srgb').raw().toBuffer();
  const sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < data.length; i += 3) {
    if (main.some((v, c) => Math.abs(data[i + c]! - v) > 16)) continue;
    main.forEach((_, c) => (sum[c]! += data[i + c]!));
    n++;
  }
  return hex(n ? sum.map((v) => v / n) : main);
}

/** The image's main colour as `#rrggbb` (sharp's most frequent colour bin): a Book's tones, from its Cover and its Back cover. */
export async function mainColour(original: Buffer): Promise<string> {
  const { dominant } = await sharp(original, { limitInputPixels: 50_000_000 }).toColourspace('srgb').stats();
  return hex([dominant.r, dominant.g, dominant.b]);
}

/**
 * The band along the Cover's spine (its left edge), as a printed hardcover's spine cloth wraps onto the boards: its
 * colour as `#rrggbb` and its width as a share of the Cover's (#208). None when the left edge's colour is near the
 * Cover's `main` colour, runs past half the Cover, or stops at once (art up to the spine).
 */
export async function spineBand(
  original: Buffer,
  main: string,
): Promise<{ colour: string; width: number } | undefined> {
  const image = sharp(original, { limitInputPixels: 50_000_000 });
  const { autoOrient } = await image.metadata();
  /** The Cover as `w` columns of 100 rows: one column, and whether most of one is `near` a colour. */
  const columns = async (w: number) => {
    const H = 100;
    const data = await image
      .clone()
      .autoOrient()
      .toColourspace('srgb')
      .removeAlpha()
      .resize({ width: w, height: H, fit: 'fill' })
      .raw()
      .toBuffer();
    const column = (x: number) => Array.from({ length: H }, (_, y) => [0, 1, 2].map((c) => data[(y * w + x) * 3 + c]!));
    return { column, mostly: (x: number, near: (p: number[]) => boolean) => column(x).filter(near).length >= 0.6 * H };
  };

  // Wide columns find the band and its colour, past specks and the cloth's own grain.
  const W = 200;
  const wide = await columns(W);
  const edge = wide.column(1); // column 0 may be a resampled edge
  const colour = [0, 1, 2].map((c) => edge.map((p) => p[c]!).sort((a, b) => a - b)[edge.length >> 1]!); // per channel median
  const near = (p: number[]) => Math.hypot(...p.map((v, c) => v - colour[c]!)) < 40;
  let x = 1;
  while (x < W && wide.mostly(x, near)) x++;
  if (x < 0.02 * W || x > 0.5 * W || near(rgb(main))) return undefined;

  // Fine ones find where it ends, within a wide column of there: rounded to 0.5% of the Cover, the cloth drawn over it
  // stopped up to 2.5 px short on a 500 px Cover (#423). Never more columns than the Cover has pixels: enlarging blurs the end.
  const F = Math.min(2000, autoOrient.width);
  const fine = await columns(F);
  let end = Math.floor(((x - 1) / W) * F);
  while (end < Math.min((x + 1) / W, 0.5) * F && fine.mostly(end, near)) end++;
  return { colour: hex(colour), width: Math.min(end / F, 0.5) };
}

/**
 * The band on the Back cover, as `spineBand` measures the Cover's (#425): along its right edge, where the spine is, or
 * else along its left, where a print file may have it.
 */
export async function backSpine(
  original: Buffer,
  main: string,
): Promise<{ width: number; side: 'left' | 'right' } | undefined> {
  const mirrored = await sharp(original, { limitInputPixels: 50_000_000 }).autoOrient().flop().png().toBuffer();
  const right = await spineBand(mirrored, main);
  if (right) return { width: right.width, side: 'right' };
  const left = await spineBand(original, main);
  return left && { width: left.width, side: 'left' };
}
