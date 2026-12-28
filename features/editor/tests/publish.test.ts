import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  PUBLISHED_KEY,
  folderStorage,
  readDraftForEdit,
  readDraftShelf,
  readPublished,
  setSiteText,
  type Storage,
} from '@books/books/node';
import { discard, publish } from '../src/server.ts';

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
  await setSiteText(content, { field: 'intro', locale: 'en', value: 'Edited' }, null);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it('without a session, Publish and Discard refuse and change nothing', async () => {
  owner.email = null;
  expect(await publish(content)).toEqual({ error: 'unauthorized' });
  expect(await discard(content)).toEqual({ error: 'unauthorized' });
  expect((await readDraftShelf(content)).differs).toBe(true);
});

it('an Owner publishes the Draft', async () => {
  owner.email = 'owner@example.com';
  expect(await publish(content)).toEqual({ ok: true });
  expect((await readPublished(content)).intro).toEqual({ en: 'Edited' });
});

it("an Owner discards the Draft: the published texts and the Draft's new ETag come back, so the page needs no reload", async () => {
  owner.email = 'owner@example.com';
  const result = await discard(content);
  expect(result).toEqual({
    etag: (await readDraftForEdit(content)).etag,
    texts: { siteTitle: { en: 'Placeholder' }, intro: { en: 'Placeholder intro' }, books: [] },
  });
  expect((await readDraftShelf(content)).differs).toBe(false);
  expect((await readPublished(content)).intro).toEqual({ en: 'Placeholder intro' });
});

it('a store failure is a code, not a throw', async () => {
  owner.email = 'owner@example.com';
  const broken = { ...content, put: () => Promise.reject(new Error('down')) };
  expect(await publish(broken)).toEqual({ error: 'failed' });
  expect(await discard(broken)).toEqual({ error: 'failed' });
});
