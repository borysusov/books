import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bookJsonSchema, previewPageLimit, referencedKeys } from '../src/index.ts';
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

// The Cover is larger than the trim, with marks at its very edges (art that wraps onto the spine): kept whole.
const CW = TW + 2 * B;
const CH = TH + 2 * B;
const CPX = { w: Math.round((CW / 25.4) * 600), h: Math.round((CH / 25.4) * 600) };
const EDGE = 1.5; // mm: each edge mark, well inside the 3 mm an even bleed crop would remove
const cover: PdfPage = {
  w: CW,
  h: CH,
  rects: [
    { x: 0, y: 0, w: CW, h: CH, rgb: WHITE },
    { x: 0, y: 0, w: EDGE, h: CH, rgb: BAND },
    { x: CW - EDGE, y: 0, w: EDGE, h: CH, rgb: BAND },
    { x: 0, y: 0, w: CW, h: EDGE, rgb: BAND },
    { x: 0, y: CH - EDGE, w: CW, h: EDGE, rgb: BAND },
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
  Array.from({ length: Math.floor((to - from) / 0.3) }, (_, k) => ({
    x: from + k * 0.3,
    y: 0,
    w: 0.1,
    h: TH,
    rgb: BLACK,
  }));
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
// The Back cover, a little larger than the trim as the Cover is: grey, its spine band on the right.
const back: PdfPage = {
  w: CW,
  h: CH,
  rects: [
    { x: 0, y: 0, w: CW, h: CH, rgb: GREY },
    { x: CW - EDGE, y: 0, w: EDGE, h: CH, rgb: BAND },
  ],
};
const PREVIEW = 5; // the default Preview: the Cover and the first 5 Spreads, 11 Pages

async function pixel(file: string, x: number, y: number): Promise<number[]> {
  return [
    ...(await sharp(file)
      .extract({ left: Math.floor(x), top: Math.floor(y), width: 1, height: 1 })
      .removeAlpha()
      .raw()
      .toBuffer()),
  ];
}
const near = (actual: number[], rgb: RGB) =>
  expect(
    actual.every((c, i) => Math.abs(c - rgb[i]!) <= 3),
    `${actual} ≈ ${rgb}`,
  ).toBe(true);
const raw = (img: ReturnType<typeof sharp>) => img.removeAlpha().raw().toBuffer();

describe('import: Print PDF → Book folder → store', () => {
  let dir: string;
  let originals: string;
  let bookDir: string;
  const pdf = (name: string, pages: PdfPage[]) =>
    writeFile(join(dir, name), printPdf(pages)).then(() => join(dir, name));
  const page = (n: number) => join(bookDir, 'pages', `${String(n).padStart(3, '0')}.png`);
  const PAGES = Array.from({ length: 1 + 2 * PREVIEW }, (_, i) => `${String(i + 1).padStart(3, '0')}.png`);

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

    // 7 Spreads: the 6th and the 7th's left half are past the Preview and never rendered.
    const spreads = [
      stripedSpread(YELLOW, GREEN),
      bledSpread,
      spread(GREEN, YELLOW),
      spread(PURPLE, ORANGE),
      spread(CYAN, GREY),
      spread(RED, RED),
      { ...bledSpread, rects: bledSpread.rects.map((r) => (r.rgb === ORANGE ? { ...r, rgb: YELLOW } : r)) }, // the last one: its right half is the Pastedown
    ];
    await importPrintPdf(await pdf('print.pdf', [cover, ...spreads, back]), bookDir);
  }, 60_000);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('renders only the Cover and the Preview Spreads, 001 to 011, the Cover at its own size, every Page at exactly the trim size', async () => {
    expect(await readdir(join(bookDir, 'pages'))).toEqual(PAGES);
    for (const [i, f] of PAGES.entries()) {
      const m = await sharp(join(bookDir, 'pages', f)).metadata();
      const size = i === 0 ? CPX : PX;
      expect([m.format, m.channels, m.width, m.height]).toEqual(['png', 3, size.w, size.h]);
    }
    near(await pixel(page(6), 0, 0), GREEN);
    near(await pixel(page(7), PX.w - 1, PX.h - 1), YELLOW);
    near(await pixel(page(8), 0, 0), PURPLE);
    near(await pixel(page(9), PX.w - 1, PX.h - 1), ORANGE);
    near(await pixel(page(10), 0, 0), CYAN);
    near(await pixel(page(11), PX.w - 1, PX.h - 1), GREY);
  });

  it("renders the last Spread's right half as the Pastedown, cropped as a Page is and in a Page's proportions (#424)", async () => {
    const file = join(bookDir, 'pastedown.png');
    const m = await sharp(file).metadata();
    expect([m.format, m.width, m.height]).toEqual(['png', PX.w, PX.h]);
    // no bleed on any side, and the outer stripe whole
    near(await pixel(file, 0, 0), YELLOW);
    near(await pixel(file, 0, PX.h - 1), YELLOW);
    near(await pixel(file, PX.w - 61, PX.h / 2), YELLOW);
    near(await pixel(file, PX.w - 1, PX.h - 1), CYAN);
    expect((await readdir(bookDir)).filter((f) => f.startsWith('pastedown'))).toEqual(['pastedown.png']);
  });

  it('renders the last PDF page as the Back cover, whole, its spine on the right (#425)', async () => {
    const file = join(bookDir, 'back-cover.png');
    const m = await sharp(file).metadata();
    expect([m.format, m.width, m.height]).toEqual(['png', CPX.w, CPX.h]);
    near(await pixel(file, 0, 0), GREY);
    near(await pixel(file, CPX.w - 1, CPX.h - 1), BAND);
    expect((await readdir(bookDir)).sort()).toEqual([
      'back-cover.png',
      'book.json',
      'pages',
      'pastedown.png',
      'print.pdf',
    ]);
  });

  it('keeps the whole Cover page, its edge marks included', async () => {
    const mark = Math.round((1 / 25.4) * 600); // 1 mm in: inside each 1.5 mm edge mark
    near(await pixel(page(1), mark, CPX.h / 2), BAND);
    near(await pixel(page(1), CPX.w - 1 - mark, CPX.h / 2), BAND);
    near(await pixel(page(1), CPX.w / 2, mark), BAND);
    near(await pixel(page(1), CPX.w / 2, CPX.h - 1 - mark), BAND);
    near(await pixel(page(1), CPX.w / 2, CPX.h / 2), WHITE);
  });

  it('renders a Cover that is exactly the trim as the whole page', async () => {
    const trimCover: PdfPage = {
      w: TW,
      h: TH,
      rects: [
        { x: 0, y: 0, w: TW, h: TH, rgb: WHITE },
        { x: 0, y: 0, w: 10, h: TH, rgb: BAND },
      ],
    };
    const book = join(dir, 'trim-cover');
    const file = await pdf('trim-cover.pdf', [trimCover, ...Array<PdfPage>(PREVIEW).fill(spread(YELLOW, GREEN)), back]);
    await importPrintPdf(file, book);
    const { stdout } = await run('pdftoppm', ['-r', '600', '-f', '1', '-l', '1', '-png', '-singlefile', file], {
      encoding: 'buffer',
      maxBuffer: 1 << 26,
    });
    const m = await sharp(join(book, 'pages', '001.png')).metadata();
    expect([m.width, m.height]).toEqual([PX.w, PX.h]);
    // pdftoppm rounds a whole page's size up a pixel; the Cover is its top-left trim, as before the fix
    expect(await raw(sharp(join(book, 'pages', '001.png')))).toEqual(
      await raw(sharp(stdout).extract({ left: 0, top: 0, width: PX.w, height: PX.h })),
    );
  }, 60_000);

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
    const { stdout } = await run(
      'pdftoppm',
      ['-r', '600', '-f', '2', '-l', '2', '-png', '-singlefile', join(dir, 'print.pdf')],
      {
        encoding: 'buffer',
        maxBuffer: 1 << 26,
      },
    );
    const whole = sharp(stdout);
    const w = (await whole.metadata()).width;
    expect(w).toBe(2 * PX.w + 1);
    expect(await raw(sharp(page(2)))).toEqual(
      await raw(whole.clone().extract({ left: 0, top: 0, width: PX.w, height: PX.h })),
    );
    expect(await raw(sharp(page(3)))).toEqual(
      await raw(whole.clone().extract({ left: w - PX.w, top: 0, width: PX.w, height: PX.h })),
    );
  }, 60_000);

  it('copies the Print PDF and writes book.json with defaults, only when absent', async () => {
    expect(await readFile(join(bookDir, 'print.pdf'))).toEqual(await readFile(join(dir, 'print.pdf')));
    const json = bookJsonSchema.parse(JSON.parse(await readFile(join(bookDir, 'book.json'), 'utf8')));
    expect(json).toEqual({
      id: 'placeholder-book',
      slug: 'placeholder-book',
      title: 'placeholder-book',
      language: 'ru',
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
    const published = await readPublished(folderStorage(join(store, 'content')));
    const { books } = published;
    expect(books.map((b) => [b.slug, b.pages.length])).toEqual([['placeholder-book', previewPageLimit(json)]]);
    const [b] = books;
    expect([b!.cover, ...b!.pages].map((i) => [i.w, i.h])).toEqual([
      [CPX.w, CPX.h],
      ...Array(2 * PREVIEW).fill([PX.w, PX.h]),
    ]);
    expect((await folderStorage(join(store, 'public')).list()).sort()).toEqual([...referencedKeys(published)].sort());

    // a re-import keeps an edited book.json and renders the Preview it asks for
    const edited = JSON.stringify({ ...json, title: 'Edited', previewCount: 1 });
    await writeFile(join(bookDir, 'book.json'), edited);
    await importPrintPdf(join(bookDir, 'print.pdf'), bookDir);
    expect(await readFile(join(bookDir, 'book.json'), 'utf8')).toBe(edited);
    expect(await readdir(join(bookDir, 'pages'))).toEqual(PAGES.slice(0, 3));
  }, 60_000);

  it.each([
    ['has no Spreads', [cover, back], /no Spreads/],
    [
      'has a middle page that is not a Spread',
      [cover, spread(YELLOW, GREEN), single(TW, GREY), spread(YELLOW, GREEN), back],
      /page 3 is not a Spread/,
    ],
    [
      'has a Spread smaller than the trim',
      [cover, spread(YELLOW, GREEN), { ...spread(YELLOW, GREEN), h: TH - 5 }, back],
      /page 3 .*smaller than/,
    ],
    ['has fewer Spreads than the Preview', [cover, spread(YELLOW, GREEN), back], /1 Spread.*Preview needs 5/],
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
      await expect(importPrintPdf(join(bookDir, 'print.pdf'), bookDir)).rejects.toThrow(
        /pdfinfo not found.*brew install poppler/,
      );
      process.env.PATH = bin;
      await expect(importPrintPdf(join(bookDir, 'print.pdf'), bookDir)).rejects.toThrow(
        /pdftoppm not found.*brew install poppler/,
      );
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
