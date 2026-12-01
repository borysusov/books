import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bookJsonSchema, type BookJson } from '../src/index.ts';
import { DRAFT_KEY, PUBLISHED_KEY, folderStorage, readPublished, seed, unreferencedPublicFiles } from '../src/node.ts';

const details = (over: Partial<BookJson> = {}): BookJson => ({
  id: 'b1',
  slug: 'book-one',
  status: 'published',
  layout: 'single',
  language: 'ru',
  title: 'Заглушка',
  titleTranslation: { en: 'Placeholder' },
  description: {},
  previewCount: 2,
  shelfOrder: 0,
  ...over,
});

const png = (shade: number) =>
  sharp({ create: { width: 300, height: 400, channels: 3, background: { r: shade, g: shade, b: shade } } }).png().toBuffer();
const hash = (b: Buffer) => createHash('sha256').update(b).digest('hex').slice(0, 16);
const svg = (n: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#${n}${n}${n}"/></svg>`;

describe('seed: Book folders → store', () => {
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
    // single, previewCount 2: Cover + 2 Pages. 004.png is past the Preview and unreadable: opening it would throw.
    await bookFolder('book-one', details(), {
      '003.png': await png(30),
      '001.png': await png(10),
      '002.png': await png(20),
      '.DS_Store': 'not an image',
    });
    await writeFile(join(originals, 'book-one', 'pages', '004.png'), 'past the Preview', { mode: 0o000 });
    // spread, previewCount 1: Cover + 2 Pages, from SVG; 04.svg is past the Preview.
    await bookFolder('book-two', details({ id: 'b2', slug: 'book-two', layout: 'spread', previewCount: 1, shelfOrder: 1 }), {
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
    const referenced = books.flatMap((b) => [b.cover, ...b.pages]).flatMap((i) => [...i.variants, ...(i.thumbs ?? [])].flatMap((v) => [v.avif, v.webp]));
    expect((await folderStorage(join(store, 'public')).list()).sort()).toEqual(referenced.map((p) => p.slice(1)).sort());
    // per Book: 3 images × 1 size, plus 2 Cover thumbnails; × AVIF + WebP
    expect(referenced).toHaveLength(2 * (3 + 2) * 2);
    expect(two!.pages.map((p) => p.hash)).not.toContain(hash(Buffer.from(svg(4))));
  });

  it('rejects an invalid book.json with a message naming the file', async () => {
    await bookFolder('book-one', { ...details(), cover: 'x' }, { '001.png': await png(10) });
    await expect(seed(originals, store)).rejects.toThrow(/book-one\/book\.json/);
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
        details({ title: 'Из book.json', titleTranslation: { en: 'From book.json' }, description: { en: 'From book.json' }, shelfOrder: 5 }),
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
        expect(b.cover.hash).toBe(hash(await png(50)));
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
      await bookFolder('book-two', details({ id: 'b2', slug: 'book-two', shelfOrder: 1, ...text }), { '001.png': await png(20) });
      await seed(originals, store);

      for (const key of [PUBLISHED_KEY, DRAFT_KEY]) {
        const [one, two] = (await read(key)).books;
        expect(one.description).toEqual({ en: 'Edited' });
        expect({ title: two.title, titleTranslation: two.titleTranslation, description: two.description }).toEqual(text);
      }
    });

    it('stops, changing nothing, when a Book in the store has no folder in the import', async () => {
      await bookFolder('book-one', details(), { '001.png': await png(10) });
      await bookFolder('book-two', details({ id: 'b2', slug: 'book-two', shelfOrder: 1 }), { '001.png': await png(20) });
      await seed(originals, store);
      const [published, draft, files] = [await read(PUBLISHED_KEY), await read(DRAFT_KEY), await folderStorage(join(store, 'public')).list()];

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
