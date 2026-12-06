import { isDeepStrictEqual } from 'node:util';
import type { z } from 'zod';
import { manifestSchema, referencedKeys, type Book, type LOCALES, type Manifest } from './manifest.ts';
import type { Storage } from './storage.ts';

export const PUBLISHED_KEY = 'published.json';
export const DRAFT_KEY = 'draft.json';

const json = (m: Manifest) => JSON.stringify(m, null, 2) + '\n';

/** The Owner text Edit mode sets on the site (`setSiteText`) and on a Book (`setBookText`). */
export const SITE_FIELDS = ['siteTitle', 'intro', 'endNote', 'copyright', 'podcasts'] as const;
export const BOOK_FIELDS = ['title', 'titleTranslation', 'description'] as const;

/** Read with `storedManifestSchema` to accept a document with no site title yet (the seed does). */
type Schema = z.ZodType<Manifest>;

/** The published manifest; an empty one when nothing has been published yet (a store never seeded, as in a CI build). */
export async function readPublished(content: Storage, schema: Schema = manifestSchema): Promise<Manifest> {
  const raw = await content.get(PUBLISHED_KEY);
  return raw ? schema.parse(JSON.parse(raw.toString('utf8'))) : { version: 1, books: [] };
}

/** The Draft and the ETag to save it with; with no Draft yet, the published manifest and `etag` null. */
export async function readDraftForEdit(
  content: Storage,
  schema: Schema = manifestSchema,
): Promise<{ draft: Manifest; etag: string | null }> {
  const raw = await content.getVersioned(DRAFT_KEY);
  if (!raw) return { draft: await readPublished(content, schema), etag: null };
  return { draft: schema.parse(JSON.parse(raw.body.toString('utf8'))), etag: raw.etag };
}

/** The Draft; a copy of the published manifest when there is none yet. */
export async function readDraft(content: Storage, schema: Schema = manifestSchema): Promise<Manifest> {
  return (await readDraftForEdit(content, schema)).draft;
}

/**
 * Sets the site title, intro, End card note, © line or Podcasts link text in one Site language in the Draft read with `etag` (Edit mode, ADR-0003).
 * Plain text, trimmed; an empty value removes that language. The Draft's new ETag, or 'conflict' when
 * it changed since that read; the published document is never touched.
 */
export async function setSiteText(
  content: Storage,
  { field, locale, value }: { field: (typeof SITE_FIELDS)[number]; locale: (typeof LOCALES)[number]; value: string },
  etag: string | null,
): Promise<{ etag: string } | 'conflict'> {
  const { draft: current } = await readDraftForEdit(content);
  const texts = { ...current[field], [locale]: value.trim() };
  if (!texts[locale]) delete texts[locale];
  const draft = manifestSchema.parse({ ...current, [field]: texts });
  return content.putIfMatch(DRAFT_KEY, json(draft), etag);
}

/**
 * Edit mode's read: the Draft (the published manifest when there is none yet), the ETag to save it with (null then),
 * whether it differs from the published document and its Books on the Shelf, from one read of each document.
 */
export async function readDraftShelf(
  content: Storage,
): Promise<{ draft: Manifest; etag: string | null; differs: boolean; shelf: Book[] }> {
  const [raw, published] = await Promise.all([content.getVersioned(DRAFT_KEY), readPublished(content)]);
  const draft = raw ? manifestSchema.parse(JSON.parse(raw.body.toString('utf8'))) : published;
  return { draft, etag: raw?.etag ?? null, differs: !isDeepStrictEqual(draft, published), shelf: onShelf(draft) };
}

/** Whether the Draft differs from the published document: what Publish and Discard act on. */
export async function draftDiffers(content: Storage): Promise<boolean> {
  return (await readDraftShelf(content)).differs;
}

/** Publish: the published document becomes a copy of the Draft (Edit mode, ADR-0003). */
export async function publishDraft(content: Storage): Promise<void> {
  await content.put(PUBLISHED_KEY, json(await readDraft(content)));
}

/** Discard changes: the Draft becomes a copy of the published document again; that Draft and its new ETag. */
export async function discardDraft(content: Storage): Promise<{ draft: Manifest; etag: string }> {
  const draft = await readPublished(content);
  await content.put(DRAFT_KEY, json(draft));
  return { draft, etag: (await content.getVersioned(DRAFT_KEY))!.etag };
}

/**
 * Sets a Book's printed Title (one for every Site language, so `locale` is ignored), or its Translated title or
 * description in one Site language, in the Draft read with `etag`; otherwise as `setSiteText`. Throws, writing
 * nothing, for an unknown slug or an empty printed Title.
 */
export async function setBookText(
  content: Storage,
  {
    slug,
    field,
    locale,
    value,
  }: { slug: string; field: (typeof BOOK_FIELDS)[number]; locale: (typeof LOCALES)[number]; value: string },
  etag: string | null,
): Promise<{ etag: string } | 'conflict'> {
  const { draft: current } = await readDraftForEdit(content);
  const text = value.trim();
  if (!current.books.some((b) => b.slug === slug)) throw new Error(`no Book ${slug}`);
  const books = current.books.map((b) => {
    if (b.slug !== slug) return b;
    if (field === 'title') return { ...b, title: text }; // the schema refuses an empty one
    const texts = { ...b[field], [locale]: text };
    if (!text) delete texts[locale];
    return { ...b, [field]: texts };
  });
  const draft = manifestSchema.parse({ ...current, books });
  return content.putIfMatch(DRAFT_KEY, json(draft), etag);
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
