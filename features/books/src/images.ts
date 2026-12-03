import { createHash } from 'node:crypto';
import sharp, { type ResizeOptions } from 'sharp';
import { SIZES, THUMB_WIDTHS, type PageImage } from './manifest.ts';
import type { Storage } from './storage.ts';

// The image pipeline (docs/plan.md, "Image pipeline"): web copies at long side 1024/2048/4096 without
// upscaling, AVIF + WebP in sRGB, named by a hash of the original, plus a 16 px WebP blur placeholder.
// A Cover also gets Shelf thumbnails 256 and 512 px wide. A copy already in the store is not made again:
// names are content hashes, so an existing file is the same copy. A Paper tint is multiplied into every copy and the
// hash, so a tinted copy never takes an untinted one's name; an untinted Book keeps the hash of its original alone.

sharp.concurrency(1);
sharp.cache(false);

type Variant = PageImage['variants'][number];

/**
 * Cut the web copies of one original, put the missing ones in the public store, return the manifest entry.
 * `thumbs` (the Cover) adds the Shelf thumbnails; `tint` (`#rrggbb`) multiplies every copy, so white becomes it and black stays black.
 */
export async function processImage(
  original: Buffer,
  opts: { id: string; slug: string; store: Storage; thumbs?: boolean; tint?: string },
): Promise<PageImage> {
  const sha = createHash('sha256').update(original);
  if (opts.tint) sha.update(opts.tint);
  const hash = sha.digest('hex').slice(0, 16);
  const base = sharp(original, { limitInputPixels: 50_000_000 }).autoOrient();
  if (opts.tint) base.toColourspace('srgb').linear(rgb(opts.tint).map((c) => c / 255), [0, 0, 0]);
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
    const r = base.clone().resize({ ...resize, withoutEnlargement: true }).toColourspace('srgb');
    const out = await r.clone().webp({ quality: 88 }).toBuffer({ resolveWithObject: true });
    await opts.store.put(`${key}.webp`, out.data);
    await opts.store.put(`${key}.avif`, await r.clone().avif({ quality: 55 }).toBuffer());
    return { w: out.info.width, h: out.info.height, ...paths };
  };

  // Sizes above the original are skipped; an original smaller than 1024 gets one copy at its own size.
  const variants = [];
  for (const s of SIZES.filter((s, i) => i === 0 || s <= long)) variants.push(await copy(`${s}`, { width: s, height: s, fit: 'inside' }));
  const thumbs = [];
  if (opts.thumbs) for (const s of THUMB_WIDTHS) thumbs.push(await copy(`${s}w`, { width: s }));

  const blur = await base.clone().resize({ width: 16, height: 16, fit: 'inside' }).toColourspace('srgb').webp().toBuffer();
  return {
    id: opts.id,
    hash,
    w,
    h,
    variants,
    ...(opts.thumbs && { thumbs }),
    blurDataURL: `data:image/webp;base64,${blur.toString('base64')}`,
  };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (rgb: number[]) => '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('');

/** `colour` multiplied by `tint`, both `#rrggbb`: a colour of an image as the Paper tint shows it. */
export const multiply = (colour: string, tint: string) => hex(rgb(colour).map((c, i) => Math.round((c * rgb(tint)[i]!) / 255)));

/** The image's main colour as `#rrggbb` (sharp's most frequent colour bin): a Book's tone, from its Cover. */
export async function mainColour(original: Buffer): Promise<string> {
  const { dominant } = await sharp(original, { limitInputPixels: 50_000_000 }).toColourspace('srgb').stats();
  return hex([dominant.r, dominant.g, dominant.b]);
}

/**
 * The band along the Cover's spine (its left edge), as a printed hardcover's spine cloth wraps onto the boards: its
 * colour as `#rrggbb` and its width as a share of the Cover's (#208). None when the left edge's colour is near the
 * Cover's `main` colour, runs past half the Cover, or stops at once (art up to the spine).
 */
export async function spineBand(original: Buffer, main: string): Promise<{ colour: string; width: number } | undefined> {
  const W = 200; // columns looked at: the width to 0.5%
  const { data, info } = await sharp(original, { limitInputPixels: 50_000_000 })
    .autoOrient()
    .toColourspace('srgb')
    .removeAlpha()
    .resize({ width: W, height: 100, fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => [0, 1, 2].map((c) => data[(y * info.width + x) * 3 + c]!);
  const edge = Array.from({ length: info.height }, (_, y) => at(1, y)); // column 0 may be a resampled edge
  const colour = [0, 1, 2].map((c) => edge.map((p) => p[c]!).sort((a, b) => a - b)[edge.length >> 1]!); // per channel median
  const near = (p: number[]) => Math.hypot(...p.map((v, c) => v - colour[c]!)) < 40;
  let x = 1;
  while (x < W && edge.filter((_, y) => near(at(x, y))).length >= 0.6 * info.height) x++;
  if (x < 0.02 * W || x > 0.5 * W || near(rgb(main))) return undefined;
  return { colour: hex(colour), width: x / W };
}
