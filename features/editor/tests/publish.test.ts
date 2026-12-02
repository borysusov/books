import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PUBLISHED_KEY, draftDiffers, folderStorage, readPublished, setSiteText, type Storage } from '@books/books/node';
import { discard, publish } from '../src/server.ts';

const owner = vi.hoisted(() => ({ email: null as string | null }));
vi.mock('@books/auth', () => ({ getOwner: async () => owner.email }));

let dir: string;
let content: Storage;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'editor-'));
  content = folderStorage(dir);
  await content.put(PUBLISHED_KEY, JSON.stringify({ version: 1, siteTitle: { en: 'Placeholder' }, intro: { en: 'Placeholder intro' }, books: [] }));
  await setSiteText(content, { field: 'intro', locale: 'en', value: 'Edited' }, null);
});
afterEach(() => rm(dir, { recursive: true, force: true }));

it('without a session, Publish and Discard refuse and change nothing', async () => {
  owner.email = null;
  expect(await publish(content)).toBe('unauthorized');
  expect(await discard(content)).toBe('unauthorized');
  expect(await draftDiffers(content)).toBe(true);
});

it('an Owner publishes the Draft', async () => {
  owner.email = 'owner@example.com';
  expect(await publish(content)).toBe('ok');
  expect((await readPublished(content)).intro).toEqual({ en: 'Edited' });
});

it('an Owner discards the Draft', async () => {
  owner.email = 'owner@example.com';
  expect(await discard(content)).toBe('ok');
  expect(await draftDiffers(content)).toBe(false);
  expect((await readPublished(content)).intro).toEqual({ en: 'Placeholder intro' });
});

it('a store failure is a code, not a throw', async () => {
  owner.email = 'owner@example.com';
  const broken = { ...content, put: () => Promise.reject(new Error('down')) };
  expect(await publish(broken)).toBe('failed');
  expect(await discard(broken)).toBe('failed');
});
