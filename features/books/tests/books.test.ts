import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  LOCALES,
  localize,
  localizeElement,
  manifestSchema,
  previewPageLimit,
  type Book,
  type Manifest,
  type PageImage,
} from '../src/index.ts';
import {
  PUBLISHED_KEY,
  folderStorage,
  processImage,
  shelfBooks,
  unreferencedPublicFiles,
  type Storage,
} from '../src/node.ts';

const image = (slug: string, hash: string): PageImage => ({
  id: hash,
  hash,
  w: 1536,
  h: 2048,
  variants: [{ w: 768, h: 1024, avif: `/books/${slug}/${hash}-1024.avif`, webp: `/books/${slug}/${hash}-1024.webp` }],
  blurDataURL: 'data:image/webp;base64,AAAA',
});

const book = (over: Partial<Book> = {}): Book => ({
  id: 'b1',
  slug: 'book-1',
  status: 'published',
  language: 'ru',
  title: 'Заглушка',
  titleTranslation: { en: 'Placeholder' },
  description: { en: 'Placeholder' },
  cover: image('book-1', 'c0'),
  pages: [image('book-1', 'a1'), image('book-1', 'a2')],
  previewCount: 2,
  shelfOrder: 0,
  updatedAt: '2026-12-01T00:00:00Z',
  ...over,
});

const manifest = (...books: Book[]): Manifest => ({ version: 1, siteTitle: { en: 'Placeholder' }, books });

describe('manifest schema', () => {
  it('accepts a valid manifest', () => {
    expect(manifestSchema.safeParse(manifest(book())).success).toBe(true);
  });

  it('accepts the site title and intro per Site language, and rejects an unknown language or key', () => {
    const site = {
      siteTitle: { ru: 'Заглушка', en: 'Placeholder' },
      intro: { pl: 'Zaślepka' },
      endNote: { be: 'Заглушка' },
    };
    expect(manifestSchema.safeParse({ ...manifest(book()), ...site }).success).toBe(true);
    expect(manifestSchema.safeParse({ ...manifest(book()), siteTitle: { de: 'Platzhalter' } }).success).toBe(false);
    expect(manifestSchema.safeParse({ ...manifest(book()), siteSubtitle: { en: 'Placeholder' } }).success).toBe(false);
  });

  it('rejects a document with no site title in any Site language, naming the site title', () => {
    const untitled = { ...manifest(book()), siteTitle: undefined };
    for (const doc of [untitled, { ...untitled, siteTitle: {} }]) {
      const parsed = manifestSchema.safeParse(doc);
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues).toEqual([
        expect.objectContaining({ path: ['siteTitle'], message: expect.stringMatching(/site title/) }),
      ]);
    }
  });

  it('accepts the site title in one Site language; the fallback fills the others', () => {
    const doc = manifestSchema.parse({ ...manifest(book()), siteTitle: { be: 'Заглушка' } });
    for (const locale of LOCALES) expect(localize(doc.siteTitle!, locale)).toEqual({ lang: 'be', text: 'Заглушка' });
  });

  it('rejects unknown keys, such as a private original', () => {
    const b = { ...book(), cover: { ...image('book-1', 'c0'), originalKey: 'originals/book-1/cover.tif' } };
    expect(manifestSchema.safeParse(manifest(b as Book)).success).toBe(false);
  });

  it("accepts a Book's tone as #rrggbb only", () => {
    expect(manifestSchema.safeParse(manifest(book({ tone: '#3d6489' }))).success).toBe(true);
    expect(manifestSchema.safeParse(manifest(book({ tone: 'blue' }))).success).toBe(false);
  });

  it('reads a store seeded with the old endpaper colours, without them (#424)', () => {
    const old = { ...book(), endpaper: { leaf: '#5286a8' } } as Book;
    expect(manifestSchema.parse(manifest(old))).toEqual(manifest(book()));
  });

  it('rejects an unknown Book language and an empty Title', () => {
    expect(manifestSchema.safeParse(manifest(book({ language: 'pl' as 'ru' }))).success).toBe(false);
    expect(manifestSchema.safeParse(manifest(book({ title: '' }))).success).toBe(false);
  });

  it('rejects duplicate slugs and Shelf orders', () => {
    expect(manifestSchema.safeParse(manifest(book(), book({ id: 'b2' }))).success).toBe(false);
    expect(manifestSchema.safeParse(manifest(book(), book({ id: 'b2', slug: 'book-2' }))).success).toBe(false);
    expect(manifestSchema.safeParse(manifest(book(), book({ id: 'b2', slug: 'book-2', shelfOrder: 1 }))).success).toBe(
      true,
    );
  });

  it('rejects a web copy outside the public books path', () => {
    const cover = {
      ...image('book-1', 'c0'),
      variants: [{ w: 1, h: 1, avif: '/originals/x.avif', webp: '/books/book-1/c0-1024.webp' }],
    };
    expect(manifestSchema.safeParse(manifest(book({ cover }))).success).toBe(false);
  });
});

describe('Preview invariant (ADR-0004)', () => {
  const pages = (n: number) => Array.from({ length: n }, (_, i) => image('book-1', `a${i}`));

  it('at most 2 × previewCount Pages (a Spread is 2 Pages)', () => {
    expect(previewPageLimit({ previewCount: 2 })).toBe(4);
    expect(manifestSchema.safeParse(manifest(book({ previewCount: 2, pages: pages(4) }))).success).toBe(true);
    expect(manifestSchema.safeParse(manifest(book({ previewCount: 2, pages: pages(5) }))).success).toBe(false);
    expect(manifestSchema.safeParse(manifest(book({ previewCount: 0, pages: pages(1) }))).success).toBe(false);
  });
});

describe('public-files check and storage', () => {
  let dir: string;
  let content: Storage;
  let pub: Storage;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'books-'));
    content = folderStorage(join(dir, 'content'));
    pub = folderStorage(join(dir, 'public'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const publish = (m: Manifest) => content.put(PUBLISHED_KEY, JSON.stringify(m));

  it('passes when every public file is referenced', async () => {
    await publish(manifest(book()));
    for (const h of ['c0', 'a1', 'a2'])
      for (const e of ['avif', 'webp']) await pub.put(`books/book-1/${h}-1024.${e}`, 'x');
    expect(await unreferencedPublicFiles(content, pub)).toEqual([]);
  });

  it('fails on a file the published manifest does not reference', async () => {
    await publish(manifest(book()));
    await pub.put('books/book-1/c0-1024.webp', 'x');
    await pub.put('books/book-1/a3-1024.webp', 'page past the Preview');
    expect(await unreferencedPublicFiles(content, pub)).toEqual(['books/book-1/a3-1024.webp']);
  });

  it('treats every file as stray when nothing is published', async () => {
    await pub.put('books/x/a-1024.webp', 'x');
    expect(await unreferencedPublicFiles(content, pub)).toEqual(['books/x/a-1024.webp']);
  });

  it('the Shelf: only published Books, in Shelf order; empty when nothing is published', async () => {
    expect(await shelfBooks(content)).toEqual([]);
    await publish(
      manifest(
        book({ id: 'b1', slug: 'one', shelfOrder: 2 }),
        book({ id: 'b2', slug: 'two', shelfOrder: 0, status: 'draft' }),
        book({ id: 'b3', slug: 'three', shelfOrder: 1 }),
      ),
    );
    expect((await shelfBooks(content)).map((b) => b.slug)).toEqual(['three', 'one']);
  });

  it('folder storage gets, lists every key and refuses keys outside its root', async () => {
    expect(await pub.get('nope')).toBeNull();
    await pub.put('a/1', 'one');
    await pub.put('b/2', 'two');
    expect((await pub.get('a/1'))?.toString()).toBe('one');
    expect(await pub.list()).toEqual(['a/1', 'b/2']);
    await expect(pub.put('../escape', 'x')).rejects.toThrow('bad storage key');
  });

  it('image pipeline: no upscaling, AVIF + WebP, hash names, 16 px blur', async () => {
    const original = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#808080' } })
      .png()
      .toBuffer();
    const img = await processImage(original, { id: 'p1', slug: 'book-1', store: pub });
    expect(img.variants).toEqual([
      { w: 1024, h: 768, avif: `/books/book-1/${img.hash}-1024.avif`, webp: `/books/book-1/${img.hash}-1024.webp` },
    ]);
    expect(await pub.list()).toEqual([`books/book-1/${img.hash}-1024.avif`, `books/book-1/${img.hash}-1024.webp`]);
    const blur = await sharp(Buffer.from(img.blurDataURL.split(',')[1]!, 'base64')).metadata();
    expect([blur.format, blur.width, blur.height]).toEqual(['webp', 16, 12]);
  });

  const portrait = () =>
    sharp({ create: { width: 1200, height: 1600, channels: 3, background: '#808080' } })
      .png()
      .toBuffer();

  it('a Cover also gets Shelf thumbnails 256 and 512 px wide, AVIF + WebP; the viewer copies stay as they are', async () => {
    const img = await processImage(await portrait(), { id: 'cover', slug: 'book-1', store: pub, thumbs: true });
    const key = (s: string, e: string) => `/books/book-1/${img.hash}-${s}.${e}`;
    expect(img.variants).toEqual([{ w: 768, h: 1024, avif: key('1024', 'avif'), webp: key('1024', 'webp') }]);
    expect(img.thumbs).toEqual([
      { w: 256, h: 341, avif: key('256w', 'avif'), webp: key('256w', 'webp') },
      { w: 512, h: 683, avif: key('512w', 'avif'), webp: key('512w', 'webp') },
    ]);
    expect(await pub.list()).toHaveLength(6);
    expect(manifestSchema.safeParse(manifest(book({ cover: img }))).success).toBe(true);
  });

  it('a landscape Cover also gets a 768 px thumbnail, between 512 and its 1024 px wide viewer copy (#290)', async () => {
    const landscape = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: '#808080' } })
      .png()
      .toBuffer();
    const img = await processImage(landscape, { id: 'cover', slug: 'book-1', store: pub, thumbs: true });
    expect(img.variants.map((v) => v.w)).toEqual([1024]);
    expect(img.thumbs?.map((t) => [t.w, t.h])).toEqual([
      [256, 192],
      [512, 384],
      [768, 576],
    ]);
  });

  it('a Page gets no thumbnails', async () => {
    expect((await processImage(await portrait(), { id: 'p1', slug: 'book-1', store: pub })).thumbs).toBeUndefined();
  });

  it('only the copies missing from the store are made: an older store gets just the thumbnails', async () => {
    const original = await portrait();
    const before = await processImage(original, { id: 'cover', slug: 'book-1', store: pub });
    const puts: string[] = [];
    const store: Storage = { ...pub, put: (k, b) => (puts.push(k), pub.put(k, b)) };
    const after = await processImage(original, { id: 'cover', slug: 'book-1', store, thumbs: true });
    expect(after.variants).toEqual(before.variants);
    expect(puts.sort()).toEqual(
      ['256w.avif', '256w.webp', '512w.avif', '512w.webp'].map((s) => `books/book-1/${before.hash}-${s}`),
    );
    puts.length = 0;
    expect(await processImage(original, { id: 'cover', slug: 'book-1', store, thumbs: true })).toEqual(after);
    expect(puts).toEqual([]);
  });

  it('thumbnails count as referenced public files', async () => {
    const cover = {
      ...image('book-1', 'c0'),
      thumbs: [{ w: 256, h: 341, avif: '/books/book-1/c0-256w.avif', webp: '/books/book-1/c0-256w.webp' }],
    };
    await publish(manifest(book({ cover, pages: [] })));
    for (const f of ['c0-1024', 'c0-256w'])
      for (const e of ['avif', 'webp']) await pub.put(`books/book-1/${f}.${e}`, 'x');
    expect(await unreferencedPublicFiles(content, pub)).toEqual([]);
  });
});

describe('localize: Site language → en → Book language → any, tagged with the language shown', () => {
  it.each([
    [{ pl: 'pl', en: 'en', ru: 'ru' }, 'pl', { lang: 'pl', text: 'pl' }],
    [{ en: 'en', ru: 'ru' }, 'pl', { lang: 'en', text: 'en' }],
    [{ ru: 'ru' }, 'pl', { lang: 'ru', text: 'ru' }],
    [{ be: 'be' }, 'pl', { lang: 'be', text: 'be' }], // never empty while any language has text
    [{}, 'en', undefined],
  ] as const)('%j in %s → %j', (text, locale, expected) => {
    expect(localize(text, locale, 'ru')).toEqual(expected);
  });

  it.each([
    [{ ru: 'ru', be: 'be', en: 'en' }, 'pl', 'en'],
    [{ be: 'be', ru: 'ru', pl: 'pl' }, 'en', 'ru'],
    [{ be: 'be', pl: 'pl' }, 'en', 'be'],
  ] as const)('text not tied to a Book: Site language → en → ru → be; %j in %s → %s', (text, locale, lang) => {
    expect(localize(text, locale)?.lang).toBe(lang);
  });

  it('localizeElement: its own `lang` only when it falls back to another language', () => {
    expect(localizeElement({ pl: 'Zaślepka', en: 'Placeholder' }, 'pl')).toEqual({ text: 'Zaślepka', lang: undefined });
    expect(localizeElement({ en: 'Placeholder' }, 'pl')).toEqual({ text: 'Placeholder', lang: 'en' });
    expect(localizeElement({}, 'pl')).toBeUndefined();
  });
});
