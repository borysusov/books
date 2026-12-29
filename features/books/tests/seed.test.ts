import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rgb } from '../src/colour.ts';
import { backSpine, spineBand } from '../src/picture-colours.ts';
import { bookJsonSchema, manifestSchema, referencedKeys, type BookJson, type Manifest } from '../src/index.ts';
import {
  DRAFT_KEY,
  PUBLISHED_KEY,
  folderStorage,
  readDraft,
  readPublished,
  seed,
  unreferencedPublicFiles,
} from '../src/node.ts';

const details = (over: Partial<BookJson> = {}): BookJson => ({
  id: 'b1',
  slug: 'book-one',
  status: 'published',
  language: 'ru',
  title: 'Заглушка',
  titleTranslation: { en: 'Placeholder' },
  description: {},
  previewCount: 1,
  shelfOrder: 0,
  ...over,
});

const png = (shade: number) =>
  sharp({ create: { width: 300, height: 400, channels: 3, background: { r: shade, g: shade, b: shade } } })
    .png()
    .toBuffer();
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const svg = (n: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#${n}${n}${n}"/></svg>`;

// CI runners have run sharp's AVIF encoding over 10× slower than locally (#105).
describe('seed: Book folders → store', { timeout: 30_000 }, () => {
  let dir: string;
  let originals: string;
  let store: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'seed-'));
    originals = join(dir, 'originals');
    store = join(dir, 'store');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  async function bookFolder(slug: string, json: unknown, pages: Record<string, Buffer | string>) {
    await mkdir(join(originals, slug, 'pages'), { recursive: true });
    await writeFile(join(originals, slug, 'book.json'), JSON.stringify(json));
    for (const [name, data] of Object.entries(pages)) await writeFile(join(originals, slug, 'pages', name), data);
  }

  it('publishes the Cover and the Preview Pages only, and never opens a Page past the Preview', async () => {
    // previewCount 1: Cover + 2 Pages. 004.png is past the Preview and unreadable: opening it would throw.
    await bookFolder('book-one', details(), {
      '003.png': await png(30),
      '001.png': await png(10),
      '002.png': await png(20),
      '.DS_Store': 'not an image',
    });
    await writeFile(join(originals, 'book-one', 'pages', '004.png'), 'past the Preview', { mode: 0o000 });
    // the same, from SVG; 04.svg is past the Preview.
    await bookFolder('book-two', details({ id: 'b2', slug: 'book-two', shelfOrder: 1 }), {
      '01.svg': svg(1),
      '02.svg': svg(2),
      '03.svg': svg(3),
      '04.svg': svg(4),
    });

    const before = Date.now();
    await seed(originals, store);

    const { books } = await readPublished(folderStorage(join(store, 'content')));
    const [one, two] = books;
    expect(books.map((b) => b.slug)).toEqual(['book-one', 'book-two']);
    expect(one!.title).toBe('Заглушка');
    expect(one!.pages).toHaveLength(2);
    expect(two!.pages).toHaveLength(2);
    expect(Date.parse(one!.updatedAt)).toBeGreaterThanOrEqual(before - 1000);

    // Name order: 001 is the Cover, then 002, 003 (by hash of their bytes).
    expect(one!.cover.hash).toBe(hash(await png(10)));
    expect(one!.pages.map((p) => p.hash)).toEqual([hash(await png(20)), hash(await png(30))]);
    expect(two!.pages.map((p) => p.hash)).toEqual([hash(Buffer.from(svg(2))), hash(Buffer.from(svg(3)))]);

    // public/ holds exactly the Cover and Preview copies, nothing from 04.svg.
    const referenced = [...referencedKeys({ version: 1, books })].sort();
    expect((await folderStorage(join(store, 'public')).list()).sort()).toEqual(referenced);
    // per Book: 3 images × 1 size, plus 2 Cover thumbnails; × AVIF + WebP
    expect(referenced).toHaveLength(2 * (3 + 2) * 2);
    expect(two!.pages.map((p) => p.hash)).not.toContain(hash(Buffer.from(svg(4))));
  });

  it("takes each Book's tone from its Cover's main colour, and gives the same tone on a reseed", async () => {
    const red = await sharp({ create: { width: 300, height: 400, channels: 3, background: { r: 180, g: 40, b: 40 } } })
      .png()
      .toBuffer();
    await bookFolder('book-one', details(), { '001.png': red, '002.png': await png(20) });
    await seed(originals, store);
    const tone = async () => (await readPublished(folderStorage(join(store, 'content')))).books[0]!.tone!;
    const first = await tone();
    expect(first).toMatch(/^#[0-9a-f]{6}$/);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(first.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(2 * g!);
    expect(r).toBeGreaterThan(2 * b!);
    await seed(originals, store);
    expect(await tone()).toBe(first);
  });

  it("takes the colour and width of a band along the Cover's spine; a Cover without one has none (#208)", async () => {
    const band = { width: 45, height: 400, channels: 3, background: { r: 27, g: 31, b: 94 } } as const;
    const banded = await sharp({
      create: { width: 300, height: 400, channels: 3, background: { r: 200, g: 232, b: 216 } },
    })
      .composite([{ input: { create: band }, left: 0, top: 0 }])
      .png()
      .toBuffer();
    await bookFolder('book-one', details(), { '001.png': banded, '002.png': await png(20) });
    await bookFolder('book-two', details({ id: 'b2', slug: 'book-two', shelfOrder: 1 }), {
      '001.png': await png(10),
      '002.png': await png(20),
    });
    await seed(originals, store);
    const [one, two] = (await readPublished(folderStorage(join(store, 'content')))).books;
    expect(one!.spine).toEqual({ colour: '#1b1f5e', width: 0.15 });
    expect(two!.spine).toBeUndefined();
  });

  it.each([
    { cover: 4000, band: 571 }, // 14.275%
    { cover: 1000, band: 143 },
    { cover: 1000, band: 500 }, // the widest a band may be
  ])('finds the end of a $band px band on a $cover px Cover to 0.05% of its width (#423)', async ({ cover, band }) => {
    const size = { height: 200, channels: 3 } as const;
    const banded = await sharp({ create: { ...size, width: cover, background: '#c8e8d8' } })
      .composite([{ input: { create: { ...size, width: band, background: '#1b1f5e' } }, left: 0, top: 0 }])
      .png()
      .toBuffer();
    const found = await spineBand(banded, '#c8e8d8');
    expect(found!.colour).toBe('#1b1f5e');
    expect(Math.abs(found!.width - band / cover)).toBeLessThanOrEqual(0.0005);
    expect(found!.width).toBeLessThanOrEqual(0.5); // what the manifest takes
  });

  it("publishes the Pastedown beside the Cover and the Preview Pages, in a Page's proportions, and nothing else (#424)", async () => {
    await bookFolder('book-one', details(), {
      '001.png': await png(10),
      '002.png': await png(20),
      '003.png': await png(30),
    });
    await writeFile(join(originals, 'book-one', 'pastedown.png'), await png(40));
    await seed(originals, store);
    const book = (await readPublished(folderStorage(join(store, 'content')))).books[0]!;
    expect(book.pastedown!.hash).toBe(hash(await png(40)));
    expect(book.pastedown!.thumbs).toBeUndefined();
    expect(book.pastedown!.w / book.pastedown!.h).toBe(book.pages[0]!.w / book.pages[0]!.h);
    const files = await folderStorage(join(store, 'public')).list();
    const of = (hash: string) => files.filter((f) => f.includes(hash)).length;
    expect([of(book.cover.hash), ...book.pages.map((p) => of(p.hash)), of(book.pastedown!.hash)]).toEqual([6, 2, 2, 2]);
    expect(files).toHaveLength(12);
    const { content, publicStore } = {
      content: folderStorage(join(store, 'content')),
      publicStore: folderStorage(join(store, 'public')),
    };
    await publicStore.put('books/book-one/0123456789abcdef-1024.webp', 'another Page');
    expect(await unreferencedPublicFiles(content, publicStore)).toEqual(['books/book-one/0123456789abcdef-1024.webp']);
  });

  it('publishes the Cover, the Preview Pages, the Pastedown and the Back cover, and no other file (#425)', async () => {
    await bookFolder('book-one', details(), { '001.png': await png(10), '002.png': await png(20) });
    await writeFile(join(originals, 'book-one', 'pastedown.png'), await png(40));
    await writeFile(join(originals, 'book-one', 'back-cover.png'), await png(50));
    await seed(originals, store);
    const book = (await readPublished(folderStorage(join(store, 'content')))).books[0]!;
    expect(book.backCover!.hash).toBe(hash(await png(50)));
    expect(book.backCover!.thumbs).toBeUndefined();
    expect(book.backSpineWidth).toBeUndefined(); // one colour: no band
    const files = await folderStorage(join(store, 'public')).list();
    const own = [book.cover, ...book.pages, book.pastedown!, book.backCover!].map((p) => p.hash);
    expect(own).toHaveLength(4);
    for (const h of own) expect(files.some((f) => f.includes(h))).toBe(true);
    expect(files.filter((f) => !own.some((h) => f.includes(h)))).toEqual([]);
  });

  it("stores the Back cover's main colour, not its band's; a Book without a Back cover has none (#468)", async () => {
    const size = { height: 400, channels: 3 } as const;
    const back = await sharp({ create: { ...size, width: 300, background: '#8a5fb0' } })
      .composite([{ input: { create: { ...size, width: 45, background: '#1b1f5e' } }, left: 255, top: 0 }])
      .png()
      .toBuffer();
    const pages = { '001.png': await png(10), '002.png': await png(20) };
    await bookFolder('book-one', details(), pages);
    await writeFile(join(originals, 'book-one', 'back-cover.png'), back);
    await bookFolder('book-two', details({ id: 'b2', slug: 'book-two', shelfOrder: 1 }), pages);
    await seed(originals, store);
    const [one, two] = (await readPublished(folderStorage(join(store, 'content')))).books;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(one!.backTone!.slice(i, i + 2), 16));
    // the main colour is a bin's middle, up to 8 of 255 off (sharp's `dominant`)
    expect([Math.abs(r! - 0x8a), Math.abs(g! - 0x5f), Math.abs(b! - 0xb0)].every((off) => off <= 8)).toBe(true);
    expect(two!.backTone).toBeUndefined();
  });

  it("measures the band on the Back cover, whatever the Cover's width, and finds its side (#425)", async () => {
    const size = { height: 200, channels: 3 } as const;
    const back = (left: number) =>
      sharp({ create: { ...size, width: 1000, background: '#c8e8d8' } })
        .composite([{ input: { create: { ...size, width: 120, background: '#1b1f5e' } }, left, top: 0 }])
        .png()
        .toBuffer();
    expect(await backSpine(await back(880), '#c8e8d8')).toEqual({ width: expect.closeTo(0.12, 3), side: 'right' });
    expect(await backSpine(await back(0), '#c8e8d8')).toEqual({ width: expect.closeTo(0.12, 3), side: 'left' });
    expect(await backSpine(await back(440), '#c8e8d8')).toBeUndefined();
  });

  it('a Book folder imported before the Pastedown and the Back cover is published without them, with warnings (#424, #425)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await bookFolder('book-one', details(), { '001.png': await png(10) });
    await seed(originals, store);
    const book = (await readPublished(folderStorage(join(store, 'content')))).books[0]!;
    expect([book.pastedown, book.backCover]).toEqual([undefined, undefined]);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/book-one has no Pastedown/));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/book-one has no Back cover/));
    warn.mockRestore();
  });

  describe('Crops (#470)', () => {
    const crops = (own: unknown) => ({ ...details(), crops: { 1: own } });
    const pages = async () => ({ '001.png': await png(10), '002.png': await png(20) });
    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(() => void (warn = vi.spyOn(console, 'warn').mockImplementation(() => {})));
    afterEach(() => warn.mockRestore());

    it('a Page gets its Crops, and seeding again keeps them', async () => {
      const own = [
        { from: 0, to: 0.5 },
        { from: 0.5, to: 1.04, spareAbove: 1, keep: 'right', skip: true, column: { from: 0.6, to: 0.9, limit: 0.95 } },
      ];
      await bookFolder('book-one', crops(own), await pages());
      for (let i = 0; i < 2; i++) {
        await seed(originals, store);
        const page = (await readPublished(folderStorage(join(store, 'content')))).books[0]!.pages[0]!;
        expect(page.crops).toEqual(own);
      }
      expect(warn).not.toHaveBeenCalledWith(expect.stringMatching(/no Crop/));
    });

    it('a Page with `phoneCrops` also gets the picture in `phone/`, for a phone held upright', async () => {
      const own = [{ from: 0.2, to: 0.8, column: { from: 0.3, to: 0.7 } }];
      await bookFolder('book-one', { ...crops([{ from: 0, to: 1 }]), phoneCrops: { 1: own } }, await pages());
      await mkdir(join(originals, 'book-one/phone'));
      await writeFile(join(originals, 'book-one/phone/001.png'), await png(30));
      await seed(originals, store);
      const published = await readPublished(folderStorage(join(store, 'content')));
      const page = published.books[0]!.pages[0]!;
      expect(page.phone).toMatchObject({ id: 'phone-p1', crops: own });
      expect(page.phone!.hash).not.toBe(page.hash);
      expect(page.crops).toEqual([{ from: 0, to: 1 }]);
      expect(referencedKeys(published)).toContain(page.phone!.variants[0]!.webp.slice(1)); // or the seed deletes it
    });

    it("a Page's side colours are its own, unless book.json gives one, which takes the Paper tint", async () => {
      const page = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#1f6a6e' } })
        .composite([
          { input: { create: { width: 150, height: 400, channels: 3, background: '#cc6740' } }, left: 0, top: 0 },
        ])
        .png()
        .toBuffer();
      const sides = async (own: object) => {
        await bookFolder('book-one', { ...details(), ...own }, { '001.png': await png(10), '002.png': page });
        await seed(originals, store);
        return (await readPublished(folderStorage(join(store, 'content')))).books[0]!.pages[0]!.sides;
      };
      expect(await sides({})).toEqual(['#cc6740', '#1f6a6e']);
      expect(await sides({ sides: { 1: [null, '#ffffff'] } })).toEqual(['#cc6740', '#ffffff']);
      const [, right] = (await sides({ sides: { 1: [null, '#ffffff'] }, paperTint: '#f4eee2' }))!;
      expect(right).toBe('#f4eee2');
    });

    it('Crops added later reach both documents of a Book already in the store', async () => {
      await bookFolder('book-one', details(), await pages());
      await seed(originals, store);
      const content = folderStorage(join(store, 'content'));
      const readDraft = async () => JSON.parse((await content.get(DRAFT_KEY))!.toString()) as Manifest;
      const before = await Promise.all([readPublished(content), readDraft()]);
      expect(before.map((d) => d.books[0]!.pages[0]!.crops)).toEqual([undefined, undefined]);
      const own = [{ from: 0.1, to: 0.9 }];
      await bookFolder('book-one', crops(own), await pages());
      await seed(originals, store);
      const after = await Promise.all([readPublished(content), readDraft()]);
      expect(after.map((d) => d.books[0]!.pages[0]!.crops)).toEqual([own, own]);
    });

    it('each Crop has the exact colour along its own top and bottom, for a phone browser’s bars (#471)', async () => {
      // the left half sky over grass, the right half sand over night; a few flowers do not count
      const art = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">
        <rect width="200" height="150" fill="#bfe3f2"/><rect y="150" width="200" height="150" fill="#3f7a2b"/>
        <rect x="200" width="200" height="150" fill="#f2ecdf"/><rect x="200" y="150" width="200" height="150" fill="#101833"/>
        <rect x="20" width="30" height="40" fill="#e4572e"/></svg>`;
      const own = [
        { from: 0, to: 0.5 },
        { from: 0.5, to: 1 },
      ];
      await bookFolder('book-one', crops(own), { '001.png': await png(10), '002.svg': art });
      await seed(originals, store);
      const page = (await readPublished(folderStorage(join(store, 'content')))).books[0]!.pages[0]!;
      expect(page.bars).toEqual([
        ['#bfe3f2', '#3f7a2b'],
        ['#f2ecdf', '#101833'],
      ]);
    });

    it('along art of many colours, none of them a main one, it is their mean', async () => {
      const greens = ['#103020', '#305040', '#507060', '#709080', '#90b0a0', '#b0d0c0'];
      const meadow = greens.map((g, i) => `<rect x="${i * 50}" width="50" height="300" fill="${g}"/>`);
      const art = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300">${meadow.join('')}</svg>`;
      await bookFolder('book-one', crops([{ from: 0, to: 1 }]), { '001.png': await png(10), '002.svg': art });
      await seed(originals, store);
      const page = (await readPublished(folderStorage(join(store, 'content')))).books[0]!.pages[0]!;
      for (const c of rgb(page.bars![0]![1])) expect(c).toBeGreaterThan(0x5f);
      expect(rgb(page.bars![0]![1])[0]).toBeLessThan(0x62);
    });

    it('a Page without a Crop is a warning that names it', async () => {
      await bookFolder('book-one', details(), await pages());
      await seed(originals, store);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/book-one, Page 1 has no Crop/));
    });

    it.each([
      ['empty', [{ from: 0.5, to: 0.5 - 0.1 }], /book-one, Page 1.*empty/],
      ['past the Page', [{ from: 0.5, to: 1.06 }], /book-one, Page 1.*past the Page/],
      [
        'with its words upside down',
        [{ from: 0, to: 1, wordsAt: [0.8, 0.2] }],
        /book-one, Page 1.*end before they start/,
      ],
      ['without words in its column', [{ from: 0, to: 1, column: { from: 0.4, to: 0.4 } }], /Page 1.*empty column/],
      [
        'wider in its column than the Page',
        [{ from: 0, to: 1, column: { from: 0.4, to: 1.01 } }],
        /wider than its limit/,
      ],
      [
        'wider than its limit',
        [{ from: 0, to: 1, column: { from: 0.1, to: 0.5, limit: 0.4 } }],
        /wider than its limit/,
      ],
    ])('a Crop that is %s stops the seed', async (_, own, message) => {
      await bookFolder('book-one', crops(own), await pages());
      await expect(seed(originals, store)).rejects.toThrow(message);
    });
  });

  describe('Paper tint (#247): multiplied into every Web copy, so white reads as the tint and black stays black', () => {
    const TINT = '#f4eee2';
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const times = (hex: string, tint: string) => rgb(hex).map((c, i) => Math.round((c * rgb(tint)[i]!) / 255));
    const near = (got: number[], want: number[], by = 6) =>
      got.forEach((c, i) => expect(Math.abs(c - want[i]!), `${got} vs ${want}`).toBeLessThanOrEqual(by));
    /** The sRGB colour at (`x`, `y`), shares of the width and height, of an encoded image. */
    async function pixel(image: Buffer, x: number, y: number) {
      const { data, info } = await sharp(image)
        .toColourspace('srgb')
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const at = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 3;
      return [data[at]!, data[at + 1]!, data[at + 2]!];
    }
    const solid = (width: number, height: number, c: number[]) => ({
      create: { width, height, channels: 3 as const, background: { r: c[0]!, g: c[1]!, b: c[2]! } },
    });
    // A white Cover with a dark band along the spine and a black corner; a Page white on the left, black on the right.
    const cover = () =>
      sharp(solid(300, 400, [255, 255, 255]))
        .composite([
          { input: solid(45, 400, [27, 31, 94]), left: 0, top: 0 },
          { input: solid(75, 100, [0, 0, 0]), left: 225, top: 300 },
        ])
        .png()
        .toBuffer();
    const page = (black = 150) =>
      sharp(solid(300, 400, [255, 255, 255]))
        .composite([{ input: solid(black, 400, [0, 0, 0]), left: 300 - black, top: 0 }])
        .png()
        .toBuffer();
    const publicFile = async (path: string) => (await folderStorage(join(store, 'public')).get(path.slice(1)))!;
    const published = async () => (await readPublished(folderStorage(join(store, 'content')))).books[0]!;

    it('tints the Cover, Page, Pastedown and Back cover copies at every size and format, the Shelf thumbnails and the blur, and the tone and spine band; the Originals stay as they are', async () => {
      const [c, p] = [await cover(), await page()];
      await bookFolder('book-one', details({ paperTint: TINT }), { '001.png': c, '002.png': p });
      await writeFile(join(originals, 'book-one', 'pastedown.png'), p);
      await writeFile(join(originals, 'book-one', 'back-cover.png'), await page(100)); // mostly white: its main colour
      await seed(originals, store);
      const book = await published();

      for (const v of [...book.cover.variants, ...book.cover.thumbs!]) {
        for (const path of [v.webp, v.avif]) {
          near(await pixel(await publicFile(path), 0.6, 0.3), rgb(TINT));
          near(await pixel(await publicFile(path), 0.9, 0.9), [0, 0, 0]);
        }
      }
      for (const v of [book.pages[0]!, book.pastedown!, book.backCover!].flatMap((i) => i.variants)) {
        for (const path of [v.webp, v.avif]) {
          near(await pixel(await publicFile(path), 0.25, 0.5), rgb(TINT));
          near(await pixel(await publicFile(path), 0.75, 0.5), [0, 0, 0]);
        }
      }
      const blur = Buffer.from(book.pages[0]!.blurDataURL.split(',')[1]!, 'base64');
      near(await pixel(blur, 0.1, 0.5), rgb(TINT), 10);
      near(await pixel(blur, 0.9, 0.5), [0, 0, 0], 10);

      near(rgb(book.tone!), rgb(TINT), 10);
      near(rgb(book.backTone!), rgb(TINT), 10);
      near(rgb(book.spine!.colour), times('#1b1f5e', TINT), 2);
      expect(book).not.toHaveProperty('paperTint');
      expect([
        await readFile(join(originals, 'book-one', 'pages', '001.png')),
        await readFile(join(originals, 'book-one', 'pages', '002.png')),
      ]).toEqual([c, p]);
    });

    it('changing or removing the tint gives copies under new names in the new colour, and the old ones leave the public store', async () => {
      const p = await page();
      const seedWith = async (paperTint?: string) => {
        await bookFolder('book-one', details(paperTint ? { paperTint } : {}), {
          '001.png': await png(255),
          '002.png': p,
        });
        await seed(originals, store);
        return published();
      };
      const untinted = await seedWith();
      expect(untinted.pages[0]!.hash).toBe(hash(p));
      const tinted = await seedWith(TINT);
      const other = await seedWith('#ede5d5');
      near(await pixel(await publicFile(other.pages[0]!.variants[0]!.webp), 0.25, 0.5), rgb('#ede5d5'));
      const removed = await seedWith();

      const names = (b: typeof untinted) => [...referencedKeys({ version: 1, books: [b] })].sort();
      expect(new Set([untinted, tinted, other].map((b) => names(b).join()))).toHaveProperty('size', 3);
      expect(names(removed)).toEqual(names(untinted));
      expect((await folderStorage(join(store, 'public')).list()).sort()).toEqual(names(removed));
      near(await pixel(await publicFile(removed.pages[0]!.variants[0]!.webp), 0.25, 0.5), [255, 255, 255]);
      expect(removed.tone).toBe(untinted.tone);
    });

    it('rejects a tint that is not #rrggbb with a message naming the book.json', async () => {
      await bookFolder('book-one', details({ paperTint: 'beige' as `#${string}` }), { '001.png': await png(10) });
      await expect(seed(originals, store)).rejects.toThrow(/book-one\/book\.json/);
    });
  });

  it('gives the Cover, each Preview Page and the Back cover its texts from book.json, and names the ones without a description (#438)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const alt = (n: string) => ({ ru: `Рисунок ${n}`, be: `Малюнак ${n}`, pl: `Ilustracja ${n}`, en: `Picture ${n}` });
    const pages = { '001.png': await png(10), '002.png': await png(20), '003.png': await png(30) };
    const texts = {
      cover: { alt: alt('0'), words: 'Заглушка' },
      p1: { alt: alt('1') },
      p2: { alt: { ru: 'Рисунок 2' }, words: 'Первая строка\nВторая строка' },
      p3: { alt: alt('3'), words: 'Past the Preview' },
      'back-cover': { alt: alt('4'), words: 'Конец' },
    };
    await bookFolder('book-one', details({ texts }), pages);
    await writeFile(join(originals, 'book-one', 'back-cover.png'), await png(40));
    await seed(originals, store);
    const content = folderStorage(join(store, 'content'));
    const [one] = (await readPublished(content)).books;
    expect(one!.cover).toMatchObject(texts.cover);
    expect(one!.pages[0]).toMatchObject(texts.p1);
    expect(one!.pages[0]!.words).toBeUndefined();
    expect(one!.pages[1]).toMatchObject(texts.p2);
    expect(one!.backCover).toMatchObject(texts['back-cover']);
    // a text of a Page past the Preview is as private as its picture (ADR-0004)
    expect(JSON.stringify(one)).not.toContain('Past the Preview');
    // only Page 2 lacks some Site languages
    const named = () => warn.mock.calls.map(([line]) => String(line)).filter((line) => line.includes('screen reader'));
    expect(named()).toEqual([expect.stringMatching(/book-one.*: Page 2$/)]);

    // corrected in book.json, for a Book already in the store: both documents take it
    warn.mockClear();
    await bookFolder('book-one', details({ texts: { p1: { alt: alt('new') } } }), pages);
    await seed(originals, store);
    for (const doc of [await readPublished(content), (await readDraft(content)).draft]) {
      expect(doc.books[0]!.pages[0]!.alt).toEqual(alt('new'));
      expect(doc.books[0]!.cover.alt).toBeUndefined();
    }
    expect(named()).toEqual([expect.stringMatching(/book-one.*: Cover, Page 2, Back cover$/)]);
    warn.mockRestore();
  });

  it('rejects an invalid book.json with a message naming the file', async () => {
    await bookFolder('book-one', { ...details(), cover: 'x' }, { '001.png': await png(10) });
    await expect(seed(originals, store)).rejects.toThrow(/book-one\/book\.json/);
  });

  it('clears a thin dark frame drawn round a Page (#296): its Web copies are those of the Page without it, under a new name', async () => {
    const solid = (width: number, height: number, v: number[]) => ({
      create: { width, height, channels: 3 as const, background: { r: v[0]!, g: v[1]!, b: v[2]! } },
    });
    const art = { input: solid(100, 100, [200, 40, 40]), left: 100, top: 150 };
    const plain = await sharp(solid(300, 400, [250, 250, 250]))
      .composite([art])
      .png()
      .toBuffer();
    // The same Page with a 2 px dark line round its edge.
    const framed = await sharp(solid(300, 400, [30, 30, 30]))
      .composite([{ input: solid(296, 396, [250, 250, 250]), left: 2, top: 2 }, art])
      .png()
      .toBuffer();
    await bookFolder('book-one', details(), { '001.png': await png(255), '002.png': plain, '003.png': framed });
    await seed(originals, store);

    const [a, b] = (await readPublished(folderStorage(join(store, 'content')))).books[0]!.pages;
    const file = async (path: string) => (await folderStorage(join(store, 'public')).get(path.slice(1)))!;
    expect(a!.hash).toBe(hash(plain));
    expect([b!.hash, b!.w, b!.h, b!.blurDataURL]).toEqual([
      expect.not.stringMatching(`^(${a!.hash}|${hash(framed)})$`),
      a!.w,
      a!.h,
      a!.blurDataURL,
    ]);
    expect(b!.variants.length).toBe(a!.variants.length);
    for (const [i, v] of a!.variants.entries())
      for (const f of ['webp', 'avif'] as const) expect(await file(b!.variants[i]![f])).toEqual(await file(v[f]));
    expect(await readFile(join(originals, 'book-one', 'pages', '003.png'))).toEqual(framed);
  });

  describe('a thin line of another colour along an edge of a Page (#410)', () => {
    const [W, H] = [500, 700];
    const solid = (width: number, height: number, background: string) => ({
      create: { width, height, channels: 3 as const, background },
    });
    /** Art over the whole Page: a dark half and a light one, so every edge has both. */
    const art = [{ input: solid(W, H / 2, '#406080'), left: 0, top: 0 }];
    const page = (over: { input: ReturnType<typeof solid>; left: number; top: number }[]) =>
      sharp(solid(W, H, '#e0c040'))
        .composite([...art, ...over])
        .png()
        .toBuffer();
    const messages = () =>
      vi.mocked(console.warn).mock.calls.flatMap(([m]) => (/a line of/.test(m) ? [String(m)] : []));
    beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
    afterEach(() => vi.restoreAllMocks());

    it('warns, naming the Page and the side, and leaves the picture as it is', async () => {
      const lines = {
        left: { input: solid(4, H, '#1e1e1e'), left: 0, top: 0 },
        right: { input: solid(4, H, '#ffffff'), left: W - 4, top: 0 }, // too thick to be paper the art just missed
        top: { input: solid(W, 3, '#c02020'), left: 0, top: 0 },
        bottom: { input: solid(W, 5, '#1e1e1e'), left: 0, top: H - 5 },
      };
      const pages = await Promise.all(Object.values(lines).map((l) => page([l])));
      await bookFolder('book-one', details({ previewCount: 2 }), {
        '001.png': await png(10),
        ...Object.fromEntries(pages.map((p, i) => [`00${i + 2}.png`, p])),
      });
      await seed(originals, store);
      expect(messages()).toEqual([
        expect.stringMatching(/book-one, Page 1: .*4 px.*#1e1e1e.*left edge/),
        expect.stringMatching(/book-one, Page 2: .*4 px.*#ffffff.*right edge/),
        expect.stringMatching(/book-one, Page 3: .*3 px.*#c02020.*top edge/),
        expect.stringMatching(/book-one, Page 4: .*5 px.*#1e1e1e.*bottom edge/),
      ]);
      const [book] = (await readPublished(folderStorage(join(store, 'content')))).books;
      expect(book!.pages.map((p) => p.hash)).toEqual(pages.map(hash));
    });

    it('gives none for a plain Page, art that reaches the edges, or a wide band', async () => {
      const plain = await sharp(solid(W, H, '#ffffff'))
        .png()
        .toBuffer();
      const inside = await sharp(solid(W, H, '#ffffff'))
        .composite([{ input: solid(300, 300, '#406080'), left: 100, top: 150 }])
        .png()
        .toBuffer();
      const band = await page([{ input: solid(60, H, '#ffffff'), left: W - 60, top: 0 }]);
      await bookFolder('book-one', details({ previewCount: 2 }), {
        '001.png': await png(10),
        '002.png': plain,
        '003.png': await page([]),
        '004.png': inside,
        '005.png': band,
      });
      await seed(originals, store);
      expect(messages()).toEqual([]);
    });

    it('fills a hair of white paper past the art with the art beside it, under a new name; the Original stays', async () => {
      // 2 px of paper, then a column half paper, as Poppler draws a picture that ends between two pixels
      const missed = await page([
        { input: solid(2, H, '#ffffff'), left: W - 2, top: 0 },
        { input: solid(1, H, '#f0e8d0'), left: W - 3, top: 0 },
      ]);
      // paper on two sides that meet, and a line of its own behind it
      const corner = await page([
        { input: solid(W, 1, '#ffffff'), left: 0, top: 0 },
        { input: solid(1, H, '#ffffff'), left: 0, top: 0 },
      ]);
      const behind = await page([
        { input: solid(5, H, '#1e1e1e'), left: W - 5, top: 0 },
        { input: solid(1, H, '#ffffff'), left: W - 1, top: 0 },
      ]);
      const whole = await page([]);
      await bookFolder('book-one', details({ previewCount: 2 }), {
        '001.png': await png(10),
        '002.png': missed,
        '003.png': corner,
        '004.png': behind,
        '005.png': whole,
      });
      await seed(originals, store);
      const [a, b, , d] = (await readPublished(folderStorage(join(store, 'content')))).books[0]!.pages;
      expect(a!.hash).not.toBe(hash(missed));
      const file = async (path: string) => (await folderStorage(join(store, 'public')).get(path.slice(1)))!;
      for (const filled of [a!, b!]) {
        expect([filled.w, filled.h, filled.blurDataURL]).toEqual([d!.w, d!.h, d!.blurDataURL]);
        for (const f of ['webp', 'avif'] as const)
          expect(await file(filled.variants[0]![f])).toEqual(await file(d!.variants[0]![f]));
      }
      expect(await readFile(join(originals, 'book-one', 'pages', '002.png'))).toEqual(missed);
      expect(messages()).toEqual([expect.stringMatching(/book-one, Page 3: .*#1e1e1e.*right edge/)]);
    });
  });

  it('fails when the public store holds a file the manifest does not reference', async () => {
    await bookFolder('book-one', details(), { '001.png': await png(10) });
    await folderStorage(join(store, 'public')).put('books/book-one/stray-1024.webp', 'x');
    await expect(seed(originals, store)).rejects.toThrow(/books\/book-one\/stray-1024\.webp/);
  });

  describe('seeding again (ADR-0008: the store owns the text, the seed owns the images)', () => {
    const content = () => folderStorage(join(store, 'content'));
    const read = async (key: string) => JSON.parse((await content().get(key))!.toString('utf8'));
    /** An Owner's edit: change Book `slug` in the document at `key`. */
    async function edit(key: string, slug: string, change: Record<string, unknown>) {
      const doc = await read(key);
      doc.books = doc.books.map((b: { slug: string }) => (b.slug === slug ? { ...b, ...change } : b));
      await content().put(key, JSON.stringify(doc));
    }

    it('a first seed into an empty store writes the Draft and the published document, equal', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await seed(originals, store);
      expect(await read(DRAFT_KEY)).toEqual(await read(PUBLISHED_KEY));
      expect((await read(DRAFT_KEY)).books.map((b: { slug: string }) => b.slug)).toEqual(['book-one']);
    });

    it("keeps each document's own edited text, takes images and settings from the import, and passes the public-files check", async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10), '002.png': await png(20) });
      await seed(originals, store);
      const firstCover = (await read(PUBLISHED_KEY)).books[0].cover.hash;
      await edit(PUBLISHED_KEY, 'book-one', {
        title: 'Заглушка опубликованная',
        titleTranslation: { en: 'Published edit', pl: 'Opublikowany' },
        description: { en: 'Published description' },
      });
      await edit(DRAFT_KEY, 'book-one', {
        title: 'Заглушка черновик',
        titleTranslation: { en: 'Draft edit' },
        description: { en: 'Draft description', be: 'Чарнавік' },
      });

      // The import changes the Cover, a setting, and its own text, which must not win.
      await bookFolder(
        'book-one',
        details({
          title: 'Из book.json',
          titleTranslation: { en: 'From book.json' },
          description: { en: 'From book.json' },
          shelfOrder: 5,
          paperTint: '#f4eee2',
        }),
        { '001.png': await png(50), '002.png': await png(20) },
      );
      await seed(originals, store);

      const published = (await read(PUBLISHED_KEY)).books[0];
      const draft = (await read(DRAFT_KEY)).books[0];
      expect([published.title, published.titleTranslation, published.description]).toEqual([
        'Заглушка опубликованная',
        { en: 'Published edit', pl: 'Opublikowany' },
        { en: 'Published description' },
      ]);
      expect([draft.title, draft.titleTranslation, draft.description]).toEqual([
        'Заглушка черновик',
        { en: 'Draft edit' },
        { en: 'Draft description', be: 'Чарнавік' },
      ]);
      for (const b of [published, draft]) {
        expect(b.cover.hash).not.toBe(firstCover);
        expect(b.shelfOrder).toBe(5);
      }
      expect(await unreferencedPublicFiles(content(), folderStorage(join(store, 'public')))).toEqual([]);
    });

    it('a Book new to the store takes its text from book.json', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await seed(originals, store);
      await edit(PUBLISHED_KEY, 'book-one', { description: { en: 'Edited' } });
      await edit(DRAFT_KEY, 'book-one', { description: { en: 'Edited' } });

      const text = { title: 'Новая', titleTranslation: { en: 'New one' }, description: { ru: 'Из book.json' } };
      await bookFolder('book-two', details({ id: 'b2', slug: 'book-two', shelfOrder: 1, ...text }), {
        '001.png': await png(20),
      });
      await seed(originals, store);

      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) {
        const [one, two] = (await read(key)).books;
        expect(one.description).toEqual({ en: 'Edited' });
        expect({ title: two.title, titleTranslation: two.titleTranslation, description: two.description }).toEqual(
          text,
        );
      }
    });

    it('a first seed fills the site title and intro with the text the dictionaries had, an End card note, a © line and the Podcasts link text in every Site language', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await seed(originals, store);
      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) {
        const doc = await read(key);
        expect(Object.keys(doc.endNote).sort()).toEqual(['be', 'en', 'pl', 'ru']);
        expect(Object.keys(doc.copyright).sort()).toEqual(['be', 'en', 'pl', 'ru']);
        expect(doc.podcasts).toEqual({ ru: 'Подкасты ↗', be: 'Падкасты ↗', pl: 'Podcasty ↗', en: 'Podcasts ↗' });
        expect(doc.siteTitle).toEqual({ ru: 'Книги', be: 'Кнігі', pl: 'Książki', en: 'Books' });
        expect(doc.intro).toEqual({
          ru: 'Иллюстрированные книги для детей.',
          be: 'Ілюстраваныя кнігі для дзяцей.',
          pl: 'Ilustrowane książki dla dzieci.',
          en: 'Illustrated picture books for children.',
        });
      }
    });

    it('takes the Podcasts link URL from site.json in the import into both documents, and drops it when site.json has none', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await writeFile(join(originals, 'site.json'), JSON.stringify({ podcastsUrl: 'https://example.com/podcasts' }));
      await seed(originals, store);
      for (const key of [PUBLISHED_KEY, DRAFT_KEY])
        expect((await read(key)).podcastsUrl).toBe('https://example.com/podcasts');

      await rm(join(originals, 'site.json'));
      await seed(originals, store);
      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) expect(await read(key)).not.toHaveProperty('podcastsUrl');
    });

    it('takes the Instagram link URL from site.json into both documents, and drops it when site.json has none (#394)', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await writeFile(join(originals, 'site.json'), JSON.stringify({ instagramUrl: 'https://example.com/instagram' }));
      await seed(originals, store);
      for (const key of [PUBLISHED_KEY, DRAFT_KEY])
        expect((await read(key)).instagramUrl).toBe('https://example.com/instagram');

      await rm(join(originals, 'site.json'));
      await seed(originals, store);
      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) expect(await read(key)).not.toHaveProperty('instagramUrl');
    });

    it('takes the logo from site.json into both documents, and drops it when site.json has none (#408)', async () => {
      const logo = 'data:image/svg+xml,%3Csvg/%3E';
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await writeFile(join(originals, 'site.json'), JSON.stringify({ logo }));
      await seed(originals, store);
      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) expect((await read(key)).logo).toBe(logo);

      await rm(join(originals, 'site.json'));
      await seed(originals, store);
      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) expect(await read(key)).not.toHaveProperty('logo');
    });

    it('rejects a site.json whose Podcasts link URL is not a URL', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await writeFile(join(originals, 'site.json'), JSON.stringify({ podcastsUrl: 'not a url' }));
      await expect(seed(originals, store)).rejects.toThrow(/site\.json/);
    });

    it('fills a site text the store has none of, and the result passes the schema', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await seed(originals, store);
      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) {
        await content().put(key, JSON.stringify({ ...(await read(key)), intro: undefined }));
      }

      await seed(originals, store);

      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) {
        const doc = await read(key);
        expect(manifestSchema.safeParse(doc).success).toBe(true);
        expect(doc.intro.en).toBe('Illustrated picture books for children.');
      }
    });

    it("leaves each document's site title, intro, End card note, © line and Podcasts link text as they are", async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await seed(originals, store);
      const set = async (key: string, text: object) =>
        content().put(key, JSON.stringify({ ...(await read(key)), ...text }));
      await set(PUBLISHED_KEY, {
        siteTitle: { en: 'Published title' },
        intro: { pl: 'Opublikowany' },
        endNote: { en: 'Published note' },
        copyright: { en: '© Published' },
        podcasts: { en: 'Listen' },
      });
      await set(DRAFT_KEY, {
        siteTitle: { en: 'Draft title', be: 'Чарнавік' },
        intro: {},
        endNote: {},
        copyright: {},
        podcasts: {},
      });

      await seed(originals, store);

      const siteText = async (key: string) =>
        (({ siteTitle, intro, endNote, copyright, podcasts }) => ({ siteTitle, intro, endNote, copyright, podcasts }))(
          await read(key),
        );
      expect(await siteText(PUBLISHED_KEY)).toEqual({
        siteTitle: { en: 'Published title' },
        intro: { pl: 'Opublikowany' },
        endNote: { en: 'Published note' },
        copyright: { en: '© Published' },
        podcasts: { en: 'Listen' },
      });
      expect(await siteText(DRAFT_KEY)).toEqual({
        siteTitle: { en: 'Draft title', be: 'Чарнавік' },
        intro: {},
        endNote: {},
        copyright: {},
        podcasts: {},
      });
    });

    it('stops, changing nothing, when a Book in the store has no folder in the import', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await bookFolder('book-two', details({ id: 'b2', slug: 'book-two', shelfOrder: 1 }), {
        '001.png': await png(20),
      });
      await seed(originals, store);
      const [published, draft, files] = [
        await read(PUBLISHED_KEY),
        await read(DRAFT_KEY),
        await folderStorage(join(store, 'public')).list(),
      ];

      await rm(join(originals, 'book-two'), { recursive: true });
      await writeFile(join(originals, 'book-one', 'pages', '001.png'), await png(50));
      await expect(seed(originals, store)).rejects.toThrow(/book-two/);

      expect(await read(PUBLISHED_KEY)).toEqual(published);
      expect(await read(DRAFT_KEY)).toEqual(draft);
      expect(await folderStorage(join(store, 'public')).list()).toEqual(files);
    });
  });

  it('book.json is the Book minus cover, pages and updatedAt', () => {
    expect(bookJsonSchema.safeParse(details()).success).toBe(true);
    expect(bookJsonSchema.safeParse({ ...details(), updatedAt: '2026-12-01T00:00:00Z' }).success).toBe(false);
    expect(bookJsonSchema.safeParse({ ...details(), language: 'pl' }).success).toBe(false);
  });
});
