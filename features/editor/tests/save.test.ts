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
  await content.put(PUBLISHED_KEY, JSON.stringify({ version: 1, siteTitle: { en: 'Placeholder' }, intro: { en: 'Placeholder intro' }, books: [] }));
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

it('anything but a known field, a Site language and text fails', async () => {
  owner.email = 'owner@example.com';
  for (const bad of [{ field: 'books' }, { locale: 'de' }, { value: 1 }, { etag: 2 }])
    expect(await saveText(content, { ...input, ...bad })).toEqual({ error: 'failed' });
});
