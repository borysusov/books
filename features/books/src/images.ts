import { createHash } from 'node:crypto';
import sharp, { type ResizeOptions } from 'sharp';
import { SIZES, THUMB_WIDTHS, type PageImage } from './manifest.ts';
import type { Storage } from './storage.ts';

// The image pipeline (docs/plan.md, "Image pipeline"): web copies at long side 1024/2048/4096 without
// upscaling, AVIF + WebP in sRGB, named by a hash of the original, plus a 16 px WebP blur placeholder.
// A Cover also gets Shelf thumbnails 256 and 512 px wide. A copy already in the store is not made again:
// names are content hashes, so an existing file is the same copy.

sharp.concurrency(1);
sharp.cache(false);

type Variant = PageImage['variants'][number];

/**
 * Cut the web copies of one original, put the missing ones in the public store, return the manifest entry.
 * `thumbs` (the Cover) adds the Shelf thumbnails.
 */
export async function processImage(
  original: Buffer,
  opts: { id: string; slug: string; store: Storage; thumbs?: boolean },
): Promise<PageImage> {
  const hash = createHash('sha256').update(original).digest('hex').slice(0, 16);
  const base = sharp(original, { limitInputPixels: 50_000_000 }).autoOrient();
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

/** The image's main colour as `#rrggbb` (sharp's most frequent colour bin): a Book's tone, from its Cover. */
export async function mainColour(original: Buffer): Promise<string> {
  const { dominant } = await sharp(original, { limitInputPixels: 50_000_000 }).toColourspace('srgb').stats();
  return '#' + [dominant.r, dominant.g, dominant.b].map((c) => c.toString(16).padStart(2, '0')).join('');
}
