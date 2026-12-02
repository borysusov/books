import type { z } from 'zod';
import { manifestSchema, referencedKeys, type Book, type LOCALES, type Manifest } from './manifest.ts';
import type { Storage } from './storage.ts';

export const PUBLISHED_KEY = 'published.json';
export const DRAFT_KEY = 'draft.json';

/** Read with `storedManifestSchema` to accept a document with no site title yet (the seed does). */
type Schema = z.ZodType<Manifest>;

/** The published manifest; an empty one, which only `storedManifestSchema` accepts, when nothing has been published yet. */
export async function readPublished(content: Storage, schema: Schema = manifestSchema): Promise<Manifest> {
  const raw = await content.get(PUBLISHED_KEY);
  return schema.parse(raw ? JSON.parse(raw.toString('utf8')) : { version: 1, books: [] });
}

/** The Draft and the ETag to save it with; with no Draft yet, the published manifest and `etag` null. */
export async function readDraftForEdit(content: Storage, schema: Schema = manifestSchema): Promise<{ draft: Manifest; etag: string | null }> {
  const raw = await content.getVersioned(DRAFT_KEY);
  if (!raw) return { draft: await readPublished(content, schema), etag: null };
  return { draft: schema.parse(JSON.parse(raw.body.toString('utf8'))), etag: raw.etag };
}

/** The Draft; a copy of the published manifest when there is none yet. */
export async function readDraft(content: Storage, schema: Schema = manifestSchema): Promise<Manifest> {
  return (await readDraftForEdit(content, schema)).draft;
}

/**
 * Sets the site title or intro in one Site language in the Draft read with `etag` (Edit mode, ADR-0003).
 * Plain text, trimmed; an empty value removes that language. The Draft's new ETag, or 'conflict' when
 * it changed since that read; the published document is never touched.
 */
export async function setSiteText(
  content: Storage,
  { field, locale, value }: { field: 'siteTitle' | 'intro'; locale: (typeof LOCALES)[number]; value: string },
  etag: string | null,
): Promise<{ etag: string } | 'conflict'> {
  const { draft: current } = await readDraftForEdit(content);
  const texts = { ...current[field], [locale]: value.trim() };
  if (!texts[locale]) delete texts[locale];
  const draft = manifestSchema.parse({ ...current, [field]: texts });
  return content.putIfMatch(DRAFT_KEY, JSON.stringify(draft, null, 2) + '\n', etag);
}

/** The Books on the Shelf: only published ones, in Shelf order. */
export async function shelfBooks(content: Storage): Promise<Book[]> {
  return onShelf(await readPublished(content));
}

/** A manifest's Books on the Shelf: only published ones, in Shelf order. */
export const onShelf = ({ books }: Manifest): Book[] =>
  books.filter((b) => b.status === 'published').sort((a, b) => a.shelfOrder - b.shelfOrder);

/** Files in the public store that the published manifest does not reference (ADR-0004). Empty = pass. */
export async function unreferencedPublicFiles(content: Storage, publicStore: Storage): Promise<string[]> {
  const keys = referencedKeys(await readPublished(content));
  return (await publicStore.list()).filter((k) => !keys.has(k));
}
