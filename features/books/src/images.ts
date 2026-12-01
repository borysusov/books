import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { SIZES, type PageImage } from './manifest.ts';
import type { Storage } from './storage.ts';

// The image pipeline (docs/plan.md, "Image pipeline"): web copies at long side 1024/2048/4096 without
// upscaling, AVIF + WebP in sRGB, named by a hash of the original, plus a 16 px WebP blur placeholder.

sharp.concurrency(1);
sharp.cache(false);

/** Cut the web copies of one original, put them in the public store, return the manifest entry. */
export async function processImage(original: Buffer, opts: { id: string; slug: string; store: Storage }): Promise<PageImage> {
  const hash = createHash('sha256').update(original).digest('hex').slice(0, 16);
  const base = sharp(original, { limitInputPixels: 50_000_000 }).autoOrient();
  const { width: w, height: h } = (await base.metadata()).autoOrient;
  const long = Math.max(w, h);
  // Sizes above the original are skipped; an original smaller than 1024 gets one copy at its own size.
  const sizes = SIZES.filter((s, i) => i === 0 || s <= long);

  const variants = [];
  for (const s of sizes) {
    const r = base.clone().resize({ width: s, height: s, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb');
    const key = `books/${opts.slug}/${hash}-${s}`;
    const webp = await r.clone().webp({ quality: 88 }).toBuffer({ resolveWithObject: true });
    const avif = await r.clone().avif({ quality: 55 }).toBuffer();
    await opts.store.put(`${key}.webp`, webp.data);
    await opts.store.put(`${key}.avif`, avif);
    variants.push({ w: webp.info.width, h: webp.info.height, avif: `/${key}.avif`, webp: `/${key}.webp` });
  }

  const blur = await base.clone().resize({ width: 16, height: 16, fit: 'inside' }).toColourspace('srgb').webp().toBuffer();
  return { id: opts.id, hash, w, h, variants, blurDataURL: `data:image/webp;base64,${blur.toString('base64')}` };
}
