import { manifestSchema, referencedKeys } from './manifest.ts';
import type { Storage } from './storage.ts';

export const PUBLISHED_KEY = 'published.json';

/** Files in the public store that the published manifest does not reference (ADR-0004). Empty = pass. */
export async function unreferencedPublicFiles(content: Storage, publicStore: Storage): Promise<string[]> {
  const raw = await content.get(PUBLISHED_KEY);
  const manifest = manifestSchema.parse(raw ? JSON.parse(raw.toString('utf8')) : { version: 1, books: [] });
  const keys = referencedKeys(manifest);
  return (await publicStore.list()).filter((k) => !keys.has(k));
}
