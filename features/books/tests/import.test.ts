import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookJsonSchema, previewPageLimit } from '../src/index.ts';
import { folderStorage, importPrintPdf, readPublished, seed } from '../src/node.ts';
import { printPdf, type PdfPage } from './print-pdf.ts';

const run = promisify(execFile);
type RGB = [number, number, number];
const RED: RGB = [220, 40, 40]; // bleed: must never show
const WHITE: RGB = [255, 255, 255];
const BAND: RGB = [30, 60, 200];
const YELLOW: RGB = [240, 200, 40];
const GREEN: RGB = [40, 160, 80];
const PURPLE: RGB = [120, 40, 160];
const ORANGE: RGB = [250, 130, 20];
const BLACK: RGB = [0, 0, 0];
const CYAN: RGB = [20, 200, 220];
const GREY: RGB = [128, 128, 128];

// Trim 50.1 × 60 mm: a Page is round(50.1 / 25.4 × 600) × round(60 / 25.4 × 600) px, and the Spread
// (2367 px) is one pixel wider than two Pages, so that pixel goes at the gutter.
const TW = 50.1;
const TH = 60;
const PX = { w: 1183, h: 1417 };
const B = 3; // bleed, mm

const cover: PdfPage = {
  w: TW + 2 * B,
  h: TH + 2 * B,
  rects: [
    { x: 0, y: 0, w: TW + 2 * B, h: TH + 2 * B, rgb: RED },
    { x: B, y: B, w: TW, h: TH, rgb: WHITE },
    { x: B, y: B, w: 10, h: TH, rgb: BAND }, // the band: the first 10 mm inside the trim
  ],
};
const spread = (left: RGB, right: RGB): PdfPage => ({
  w: 2 * TW,
  h: TH,
  rects: [
    { x: 0, y: 0, w: TW, h: TH, rgb: left },
    { x: TW, y: 0, w: TW, h: TH, rgb: right },
  ],
});
// Fine black stripes (0.1 mm every 0.3 mm) from 1 mm either side of the gutter: a 1 px shift of a Page shows.
const stripes = (from: number, to: number) =>
  Array.from({ length: Math.floor((to - from) / 0.3) }, (_, k) => ({ x: from + k * 0.3, y: 0, w: 0.1, h: TH, rgb: BLACK }));
const stripedSpread = (left: RGB, right: RGB): PdfPage => {
  const s = spread(left, right);
  return { ...s, rects: [...s.rects, ...stripes(5, TW - 1), ...stripes(TW + 1, 2 * TW - 5)] };
};
const bledSpread: PdfPage = {
  w: 2 * TW + 2 * B,
  h: TH + 2 * B,
  rects: [
    { x: 0, y: 0, w: 2 * TW + 2 * B, h: TH + 2 * B, rgb: RED },
    { x: B, y: B, w: TW, h: TH, rgb: PURPLE },
    { x: B + TW, y: B, w: TW, h: TH, rgb: ORANGE },
    { x: B, y: B, w: 2, h: TH, rgb: BLACK }, // outer edges: 2 mm stripes just inside the trim
    { x: B + 2 * TW - 2, y: B, w: 2, h: TH, rgb: CYAN },
  ],
};
const single = (w: number, rgb: RGB): PdfPage => ({ w, h: TH, rects: [{ x: 0, y: 0, w, h: TH, rgb }] });
const back = single(TW, GREY);
const PREVIEW = 3; // the default Preview: the Cover and the first 3 Spreads, 7 Pages

async function pixel(file: string, x: number, y: number): Promise<number[]> {
  return [...(await sharp(file).extract({ left: Math.floor(x), top: Math.floor(y), width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
}
const near = (actual: number[], rgb: RGB) => expect(actual.every((c, i) => Math.abs(c - rgb[i]!) <= 3), `${actual} ≈ ${rgb}`).toBe(true);
const raw = (img: ReturnType<typeof sharp>) => img.removeAlpha().raw().toBuffer();

describe('import: Print PDF → Book folder → store', () => {
  let dir: string;
  let originals: string;
  let bookDir: string;
  const pdf = (name: string, pages: PdfPage[]) => writeFile(join(dir, name), printPdf(pages)).then(() => join(dir, name));
  const page = (n: number) => join(bookDir, 'pages', `${String(n).padStart(3, '0')}.png`);
  const PAGES = ['001.png', '002.png', '003.png', '004.png', '005.png', '006.png', '007.png'];

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'import-'));
    originals = join(dir, 'originals');
    bookDir = join(originals, 'placeholder-book');
    // Siblings: one Book folder with a book.json counts towards shelfOrder, a loose folder does not.
    await mkdir(join(originals, 'loose'), { recursive: true });
    await mkdir(join(originals, 'other-book'), { recursive: true });
    await writeFile(join(originals, 'other-book', 'book.json'), '{}');
    // A stale Page from an earlier import must not survive.
    await mkdir(join(bookDir, 'pages'), { recursive: true });
    await writeFile(join(bookDir, 'pages', '999.png'), 'stale');

    // 4 Spreads: the 4th and the Back cover are past the Preview and never rendered.
    const spreads = [stripedSpread(YELLOW, GREEN), bledSpread, spread(GREEN, YELLOW), spread(RED, RED)];
    await importPrintPdf(await pdf('print.pdf', [cover, ...spreads, back]), bookDir);
  }, 60_000);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('renders only the Cover and the Preview Spreads, 001 to 007, every one a PNG at exactly the trim size', async () => {
    expect(await readdir(join(bookDir, 'pages'))).toEqual(PAGES);
    for (const f of PAGES) {
      const m = await sharp(join(bookDir, 'pages', f)).metadata();
      expect([m.format, m.channels, m.width, m.height]).toEqual(['png', 3, PX.w, PX.h]);
    }
    near(await pixel(page(6), 0, 0), GREEN);
    near(await pixel(page(7), PX.w - 1, PX.h - 1), YELLOW);
  });

  it('crops the Cover bleed evenly, keeping the band where the trim puts it', async () => {
    const band = Math.round((10 / 25.4) * 600); // 236 px
    near(await pixel(page(1), 0, 0), BAND);
    near(await pixel(page(1), band - 3, PX.h - 1), BAND);
    near(await pixel(page(1), band + 3, PX.h / 2), WHITE);
    near(await pixel(page(1), PX.w - 1, PX.h - 1), WHITE);
  });

  it('splits each Spread into a left and a right Page, each keeping its outer edge', async () => {
    near(await pixel(page(2), PX.w - 1, 0), YELLOW);
    near(await pixel(page(3), 0, 0), GREEN);
    // the bled Spread: bleed gone, the 2 mm (47 px) outer stripes at the outer edges
    near(await pixel(page(4), 0, 0), BLACK);
    near(await pixel(page(4), 40, PX.h - 1), BLACK);
    near(await pixel(page(4), 60, PX.h / 2), PURPLE);
    near(await pixel(page(5), PX.w - 61, PX.h / 2), ORANGE);
    near(await pixel(page(5), PX.w - 1, PX.h - 1), CYAN);
    // Exactly: the two Pages are the Spread's outer 1183 px each; the one pixel left over is at the gutter.
    const { stdout } = await run('pdftoppm', ['-r', '600', '-f', '2', '-l', '2', '-png', '-singlefile', join(dir, 'print.pdf')], {
      encoding: 'buffer',
      maxBuffer: 1 << 26,
    });
    const whole = sharp(stdout);
    const w = (await whole.metadata()).width;
    expect(w).toBe(2 * PX.w + 1);
    expect(await raw(sharp(page(2)))).toEqual(await raw(whole.clone().extract({ left: 0, top: 0, width: PX.w, height: PX.h })));
    expect(await raw(sharp(page(3)))).toEqual(await raw(whole.clone().extract({ left: w - PX.w, top: 0, width: PX.w, height: PX.h })));
   }, 60_000);

  it('copies the Print PDF and writes book.json with defaults, only when absent', async () => {
    expect(await readFile(join(bookDir, 'print.pdf'))).toEqual(await readFile(join(dir, 'print.pdf')));
    const json = bookJsonSchema.parse(JSON.parse(await readFile(join(bookDir, 'book.json'), 'utf8')));
    expect(json).toEqual({
      id: 'placeholder-book',
      slug: 'placeholder-book',
      title: 'placeholder-book',
      language: 'ru',
      layout: 'spread',
      previewCount: PREVIEW,
      status: 'published',
      titleTranslation: {},
      description: {},
      shelfOrder: 1,
    });

    // seed into a temp store: the Cover and previewPageLimit Pages, nothing else in public/
    const store = join(dir, 'store');
    await rm(join(originals, 'other-book'), { recursive: true });
    await rm(join(originals, 'loose'), { recursive: true });
    await seed(originals, store);
    const { books } = await readPublished(folderStorage(join(store, 'content')));
    expect(books.map((b) => [b.slug, b.pages.length])).toEqual([['placeholder-book', previewPageLimit(json)]]);
    const [b] = books;
    expect([b!.cover, ...b!.pages].map((i) => [i.w, i.h])).toEqual(Array(7).fill([PX.w, PX.h]));
    const referenced = [b!.cover, ...b!.pages].flatMap((i) => i.variants.flatMap((v) => [v.avif, v.webp]).map((p) => p.slice(1)));
    expect((await folderStorage(join(store, 'public')).list()).sort()).toEqual([...new Set(referenced)].sort());

    // a re-import keeps an edited book.json and renders the Preview it asks for
    const edited = JSON.stringify({ ...json, title: 'Edited', previewCount: 1 });
    await writeFile(join(bookDir, 'book.json'), edited);
    await importPrintPdf(join(bookDir, 'print.pdf'), bookDir);
    expect(await readFile(join(bookDir, 'book.json'), 'utf8')).toBe(edited);
    expect(await readdir(join(bookDir, 'pages'))).toEqual(PAGES.slice(0, 3));
  }, 60_000);

  it.each([
    ['has no Spreads', [cover, back], /no Spreads/],
    ['has a middle page that is not a Spread', [cover, spread(YELLOW, GREEN), single(TW, GREY), spread(YELLOW, GREEN), back], /page 3 is not a Spread/],
    ['has a page smaller than its target', [cover, spread(YELLOW, GREEN), single(TW - 5, GREY)], /page 3 .*smaller than/],
    ['has fewer Spreads than the Preview', [cover, spread(YELLOW, GREEN), back], /1 Spread.*Preview needs 3/],
    ['has a rotated page', [cover, { ...spread(YELLOW, GREEN), rotate: 90 }, back], /page 2 is rotated/],
  ])('rejects a PDF that %s', async (_, pages, message) => {
    await expect(importPrintPdf(await pdf('bad.pdf', pages), join(dir, 'bad'))).rejects.toThrow(message);
  });

  it('says how to install Poppler when it is missing, and a failed import keeps the previous Pages', async () => {
    const path = process.env.PATH;
    const bin = join(dir, 'bin'); // pdfinfo only: the import fails at rendering
    await mkdir(bin);
    await symlink(execPath('pdfinfo'), join(bin, 'pdfinfo'));
    try {
      process.env.PATH = '/nonexistent';
      await expect(importPrintPdf(join(bookDir, 'print.pdf'), bookDir)).rejects.toThrow(/pdfinfo not found.*brew install poppler/);
      process.env.PATH = bin;
      await expect(importPrintPdf(join(bookDir, 'print.pdf'), bookDir)).rejects.toThrow(/pdftoppm not found.*brew install poppler/);
    } finally {
      process.env.PATH = path;
    }
    expect((await readdir(join(bookDir, 'pages'))).length).toBeGreaterThan(0);
    expect(await readdir(bookDir)).not.toContain('pages.tmp');
  });
});

/** Where a tool is on PATH. */
function execPath(tool: string): string {
  const dir = process.env.PATH!.split(':').find((d) => existsSync(join(d, tool)));
  if (!dir) throw new Error(`${tool} not on PATH`);
  return join(dir, tool);
}
