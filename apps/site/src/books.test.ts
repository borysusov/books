import type { Book, Manifest, PageImage } from '@books/books';
import { DRAFT_KEY, PUBLISHED_KEY, folderStorage } from '@books/books/node';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const image = (id: string): PageImage => {
  const v = (w: number) => ({ w, h: w, avif: `/books/one/${id}-${w}.avif`, webp: `/books/one/${id}-${w}.webp` });
  return {
    id,
    hash: 'ab',
    w: 4,
    h: 4,
    variants: [v(1024), v(2048)],
    thumbs: [v(256)],
    blurDataURL: 'data:image/webp;base64,AA',
  };
};
const book: Book = {
  id: 'b1',
  slug: 'one',
  status: 'published',
  language: 'ru',
  title: 'Placeholder',
  titleTranslation: {},
  description: {},
  cover: image('c0'),
  pages: [image('a1'), image('a2')],
  pastedown: image('d1'),
  backCover: image('e1'),
  previewCount: 2,
  shelfOrder: 0,
  updatedAt: '2026-12-01T00:00:00.000Z',
};
const manifest: Manifest = { version: 1, siteTitle: { en: 'Placeholder site' }, books: [book] };
const urls = (b: Book) =>
  [b.cover, ...b.pages, b.pastedown!, b.backCover!]
    .flatMap((p) => [...p.variants, ...(p.thumbs ?? [])])
    .flatMap((v) => [v.avif, v.webp]);

describe('the Draft in Edit mode', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'site-draft-'));
    const store = folderStorage(join(dir, 'content'));
    await store.put(PUBLISHED_KEY, JSON.stringify(manifest));
    await store.put(DRAFT_KEY, JSON.stringify({ ...manifest, intro: { en: 'Unpublished' } }));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  // `books.ts` reads the env once, when it loads
  const getDraft = async (filesUrl: string | undefined) => {
    vi.stubEnv('BOOKS_STORE', dir);
    vi.stubEnv('PUBLIC_FILES_URL', filesUrl);
    vi.resetModules();
    return (await import('./books')).getDraft();
  };

  it('prefixes every Cover, Page, Pastedown and Back cover variant URL on its Shelf with PUBLIC_FILES_URL, as on the public Shelf', async () => {
    const { shelf, differs } = await getDraft('https://files.example.com');
    expect(differs).toBe(true);
    expect(shelf.flatMap(urls)).toEqual(urls(book).map((u) => `https://files.example.com${u}`));
  });

  it('leaves the URLs unchanged with PUBLIC_FILES_URL unset', async () => {
    expect((await getDraft(undefined)).shelf.flatMap(urls)).toEqual(urls(book));
  });
});
