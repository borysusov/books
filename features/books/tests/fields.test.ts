import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  BOOK_FIELDS,
  PUBLISHED_KEY,
  SITE_FIELDS,
  folderStorage,
  readDraft,
  setBookText,
  setSiteText,
  type Storage,
} from '../src/node.ts';

let dir: string;
let content: Storage;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'fields-'));
  content = folderStorage(dir);
  const book = {
    id: 'b1',
    slug: 'one',
    status: 'published',
    layout: 'single',
    language: 'ru',
    title: 'Заглушка',
    titleTranslation: {},
    description: {},
    pages: [],
    previewCount: 0,
    shelfOrder: 0,
    updatedAt: '2026-12-01T00:00:00.000Z',
    cover: {
      id: 'cover',
      hash: 'ab',
      w: 3,
      h: 4,
      variants: [{ w: 3, h: 4, avif: '/books/one/ab-1024.avif', webp: '/books/one/ab-1024.webp' }],
      blurDataURL: 'data:image/webp;base64,AA',
    },
  };
  await content.put(
    PUBLISHED_KEY,
    JSON.stringify({ version: 1, siteTitle: { en: 'Placeholder site' }, books: [book] }),
  );
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it('every listed Owner-text field saves through its setter', async () => {
  let etag: string | null = null;
  for (const field of SITE_FIELDS)
    etag = ((await setSiteText(content, { field, locale: 'en', value: `Site ${field}` }, etag)) as { etag: string })
      .etag;
  for (const field of BOOK_FIELDS)
    etag = (
      (await setBookText(content, { slug: 'one', field, locale: 'en', value: `Book ${field}` }, etag)) as {
        etag: string;
      }
    ).etag;
  const draft = await readDraft(content);
  expect(draft.endNote).toEqual({ en: 'Site endNote' });
  expect(draft.books[0]).toMatchObject({
    title: 'Book title',
    titleTranslation: { en: 'Book titleTranslation' },
    description: { en: 'Book description' },
  });
});
