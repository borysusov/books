import { createHash } from 'node:crypto';
import sharp, { type ResizeOptions } from 'sharp';
import { rgb } from './colour.ts';
import { cleanEdges, type EdgeLine } from './edges.ts';
import { SIZES, THUMB_WIDTHS, WIDE_THUMB_WIDTH, type Crop, type PageImage } from './manifest.ts';
import { barColours, sideColours } from './picture-colours.ts';
import type { Storage } from './storage.ts';

// The image pipeline (docs/plan.md, "Image pipeline"): Web copies with a long side of 1024, 2048 and 4096 px, never
// enlarged, as AVIF and WebP in sRGB, and a 16 px blur placeholder. A copy's name is a hash of what it was made from, so
// one already in the store is not made again.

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
  const cleaned = await cleanEdges(original);
  for (const line of cleaned.lines) opts.onEdgeLine?.(line);
  // Every change to the picture is in its name, so a copy made before the change is never taken for it. A string changed
  // here renames, and so makes again, every Web copy.
  const sha = createHash('sha256').update(original);
  if (opts.tint) sha.update(opts.tint);
  if (cleaned.unframed) sha.update('no edge frame');
  if (cleaned.filled) sha.update('edge filled');
  const hash = sha.digest('hex').slice(0, 16);
  const base = sharp(cleaned.image, { limitInputPixels: 50_000_000 }).autoOrient();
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
