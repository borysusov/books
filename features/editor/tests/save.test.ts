import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PUBLISHED_KEY, folderStorage, readDraftForEdit, type Storage } from '@books/books/node';
import { saveText } from '../src/server.ts';

const owner = vi.hoisted(() => ({ email: null as string | null }));
vi.mock('@books/auth', () => ({ getOwner: async () => owner.email }));

let dir: string;
let content: Storage;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'editor-'));
  content = folderStorage(dir);
  await content.put(
    PUBLISHED_KEY,
    JSON.stringify({ version: 1, siteTitle: { en: 'Placeholder' }, intro: { en: 'Placeholder intro' }, books: [] }),
  );
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const input = { field: 'intro', locale: 'en', value: 'Edited', etag: null };

it('refuses without a session and leaves the Draft alone', async () => {
  owner.email = null;
  expect(await saveText(content, input)).toEqual({ error: 'unauthorized' });
  expect((await readDraftForEdit(content)).etag).toBeNull();
});

it('an Owner saves to the Draft and gets its new ETag; a stale ETag is a conflict', async () => {
  owner.email = 'owner@example.com';
  const saved = await saveText(content, input);
  expect(saved).toEqual({ etag: (await readDraftForEdit(content)).etag });
  expect(await saveText(content, input)).toEqual({ error: 'conflict' });
});

it('the End card note is a site field, saved without a slug', async () => {
  owner.email = 'owner@example.com';
  expect(await saveText(content, { ...input, field: 'endNote', value: 'A placeholder note' })).toHaveProperty('etag');
  expect((await readDraftForEdit(content)).draft.endNote).toEqual({ en: 'A placeholder note' });
  expect(await saveText(content, { ...input, field: 'endNote', slug: 'one' })).toEqual({ error: 'failed' });
});

it('anything but a known field, a Site language and text fails', async () => {
  owner.email = 'owner@example.com';
  for (const bad of [
    { field: 'books' },
    { locale: 'de' },
    { value: 1 },
    { etag: 2 },
    { slug: 'one' },
    { field: 'title' },
  ])
    expect(await saveText(content, { ...input, ...bad })).toEqual({ error: 'failed' });
});

it("a Book's text needs its slug; an empty printed Title fails and leaves the Draft alone", async () => {
  owner.email = 'owner@example.com';
  const cover = {
    id: 'cover',
    hash: 'ab',
    w: 3,
    h: 4,
    variants: [{ w: 3, h: 4, avif: '/books/one/ab-1024.avif', webp: '/books/one/ab-1024.webp' }],
    blurDataURL: 'data:image/webp;base64,AA',
  };
  const one = {
    id: 'b1',
    slug: 'one',
    status: 'published',
    layout: 'single',
    language: 'ru',
    title: 'Заглушка',
    titleTranslation: {},
    description: {},
  };
  const books = [{ ...one, cover, pages: [], previewCount: 0, shelfOrder: 0, updatedAt: '2026-12-01T00:00:00.000Z' }];
  await content.put(PUBLISHED_KEY, JSON.stringify({ version: 1, siteTitle: { en: 'Placeholder site' }, books }));
  const book = { ...input, field: 'description', slug: 'one', value: 'Edited description' };
  expect(await saveText(content, book)).toHaveProperty('etag');
  const { draft, etag } = await readDraftForEdit(content);
  expect(draft.books[0]!.description.en).toBe('Edited description');
  expect(await saveText(content, { ...book, field: 'title', value: '', etag })).toEqual({ error: 'failed' });
  expect((await readDraftForEdit(content)).etag).toBe(etag);
});
