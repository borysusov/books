import sharp, { type Region } from 'sharp';
import { hex, rgb } from './colour.ts';
import type { Crop } from './manifest.ts';

// The colours the seed takes from a picture: a Book's tones, its spine band, and what a phone shows beside a Page.

/** `colour` multiplied by `tint`, both `#rrggbb`: a colour of an image as the Paper tint shows it. */
export const multiply = (colour: string, tint: string) => hex(rgb(colour).map((c, i) => (c * rgb(tint)[i]!) / 255));

/** The image's main colour as `#rrggbb` (sharp's most frequent colour bin): a Book's tones, from its Cover and its Back cover. */
export async function mainColour(original: Buffer): Promise<string> {
  const { dominant } = await sharp(original, { limitInputPixels: 50_000_000 }).toColourspace('srgb').stats();
  return hex([dominant.r, dominant.g, dominant.b]);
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

/** How much of a Page counts as its edge, for the colour beside it on a phone: a share of its side there. */
const BAND = 0.06;

/** The main colour along the top and the bottom of each Crop of a Page: a phone's strips and Safari's bars take them. */
export async function barColours(image: Buffer, crops: Pick<Crop, 'from' | 'to'>[]): Promise<[string, string][]> {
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
export async function sideColours(image: Buffer): Promise<[string, string]> {
  const { width: W, height } = await sharp(image).metadata();
  const width = Math.ceil(BAND * W);
  const band = (left: number) => partColour(image, { left, top: 0, width, height });
  return [await band(0), await band(W - width)];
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
