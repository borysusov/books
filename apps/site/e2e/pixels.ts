import { rgb } from '@books/books';
import type { Page } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';
import { stored } from './stored';

export type Outline = { x: number; y: number; width: number; height: number };

/** A screenshot of `box` in device px, as linear RGB rows: `px[y][x] = [r, g, b]`. */
export const pixels = async (page: Page, box: Outline) => {
  const png = (await page.screenshot({ clip: box })).toString('base64');
  return page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
    c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, img.width, img.height).data;
    const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return Array.from({ length: img.height }, (_, y) =>
      Array.from({ length: img.width }, (_, x) => [0, 1, 2].map((ch) => lin(d[4 * (y * img.width + x) + ch]!))),
    );
  }, png);
};

/** WCAG relative luminance of a `#rrggbb` colour, 0 (black) to 1 (white). */
const luminance = (colour: string) => {
  const [r, g, b] = rgb(colour).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

/** The WCAG contrast ratio of two colours. */
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

/** A PNG of `w` × `h` px in one colour. */
export const plainPng = (w: number, h: number, rgb: readonly [number, number, number]) => {
  const chunk = (type: string, data: Buffer) => {
    const c = Buffer.alloc(12 + data.length);
    c.writeUInt32BE(data.length);
    c.write(type, 4);
    data.copy(c, 8);
    c.writeUInt32BE(crc32(c.subarray(4, 8 + data.length)), 8 + data.length);
    return c;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head.set([8, 2], 8); // 8-bit RGB
  const row = Buffer.from([0, ...Array.from({ length: 3 * w }, (_, i) => rgb[i % 3]!)]);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(Buffer.concat(Array<Buffer>(h).fill(row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

/** Every Cover and Page one plain colour: a picture's own light and dark would hide the Board's look. */
export const PLAIN = [168, 150, 140] as const;
export const plainPictures = (page: Page) =>
  page.route(/\/books\/placeholder-\w+\/[0-9a-f]+-(\d+)w?\.(webp|avif)$/, (route) => {
    const slug = /placeholder-\w+/.exec(route.request().url())![0];
    const { w, h } = stored(slug).pages[0]!;
    const body = plainPng(400, Math.round((400 * h) / w), PLAIN);
    return route.fulfill({ contentType: 'image/png', body });
  });
/** Resolves after the next two animation frames: one the viewer draws in, one after it. */
export const frames = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
