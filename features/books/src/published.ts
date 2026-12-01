import { manifestSchema, referencedKeys, type Book, type Manifest } from './manifest.ts';
import type { Storage } from './storage.ts';

export const PUBLISHED_KEY = 'published.json';
export const DRAFT_KEY = 'draft.json';

/** The published manifest; an empty one when nothing has been published yet. */
export async function readPublished(content: Storage): Promise<Manifest> {
  const raw = await content.get(PUBLISHED_KEY);
  return manifestSchema.parse(raw ? JSON.parse(raw.toString('utf8')) : { version: 1, books: [] });
}

/** The Draft; a copy of the published manifest when there is none yet. */
export async function readDraft(content: Storage): Promise<Manifest> {
  const raw = await content.get(DRAFT_KEY);
  return raw ? manifestSchema.parse(JSON.parse(raw.toString('utf8'))) : readPublished(content);
}

/** The Books on the Shelf: only published ones, in Shelf order. */
export async function shelfBooks(content: Storage): Promise<Book[]> {
  const { books } = await readPublished(content);
  return books.filter((b) => b.status === 'published').sort((a, b) => a.shelfOrder - b.shelfOrder);
}

/** Files in the public store that the published manifest does not reference (ADR-0004). Empty = pass. */
export async function unreferencedPublicFiles(content: Storage, publicStore: Storage): Promise<string[]> {
  const keys = referencedKeys(await readPublished(content));
  return (await publicStore.list()).filter((k) => !keys.has(k));
}
