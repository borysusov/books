import { isDeepStrictEqual } from 'node:util';
import { manifestSchema, referencedKeys, type Book, type Locale, type Manifest } from './manifest.ts';
import type { Storage } from './storage.ts';

export const PUBLISHED_KEY = 'published.json';
export const DRAFT_KEY = 'draft.json';

/** A content document as its file's text. */
export const manifestJson = (m: Manifest) => JSON.stringify(m, null, 2) + '\n';

/** The Owner text Edit mode sets on the site (`setSiteText`) and on a Book (`setBookText`). */
export const SITE_FIELDS = ['siteTitle', 'intro', 'endNote', 'copyright', 'podcasts'] as const;
export const BOOK_FIELDS = ['title', 'titleTranslation', 'description'] as const;

/** The published manifest; an empty one when nothing has been published yet (a store never seeded, as in a CI build). */
export async function readPublished(content: Storage): Promise<Manifest> {
  const raw = await content.get(PUBLISHED_KEY);
  return raw ? manifestSchema.parse(JSON.parse(raw.toString('utf8'))) : { version: 1, books: [] };
}

/**
 * The Draft (the published manifest when there is none yet), the ETag to save it with (null then), whether it differs
 * from the published document, and its Books on the Shelf.
 */
export async function readDraft(
  content: Storage,
): Promise<{ draft: Manifest; etag: string | null; differs: boolean; shelf: Book[] }> {
  const [raw, published] = await Promise.all([content.getVersioned(DRAFT_KEY), readPublished(content)]);
  const draft = raw ? manifestSchema.parse(JSON.parse(raw.body.toString('utf8'))) : published;
  return { draft, etag: raw?.etag ?? null, differs: !isDeepStrictEqual(draft, published), shelf: onShelf(draft) };
}

/** `texts` with `value`, trimmed, in Site language `locale`; an empty one removes that language. */
function withText(texts: Partial<Record<Locale, string>> | undefined, locale: Locale, value: string) {
  const next = { ...texts, [locale]: value.trim() };
  if (!next[locale]) delete next[locale];
  return next;
}

/** Writes `draft` if the Draft still has `etag`: its new ETag, else 'conflict'. Throws when the schema refuses it. */
const putDraft = (content: Storage, draft: Manifest, etag: string | null) =>
  content.putIfMatch(DRAFT_KEY, manifestJson(manifestSchema.parse(draft)), etag);

/**
 * Sets the site title, intro, End card note, © line or Podcasts link text in one Site language in the Draft read with `etag` (Edit mode, ADR-0003).
 * Plain text, trimmed; an empty value removes that language. The Draft's new ETag, or 'conflict' when
 * it changed since that read; the published document is never touched.
 */
export async function setSiteText(
  content: Storage,
  { field, locale, value }: { field: (typeof SITE_FIELDS)[number]; locale: Locale; value: string },
  etag: string | null,
): Promise<{ etag: string } | 'conflict'> {
  const { draft } = await readDraft(content);
  return putDraft(content, { ...draft, [field]: withText(draft[field], locale, value) }, etag);
}

/** Publish: the published document becomes a copy of the Draft (Edit mode, ADR-0003). */
export async function publishDraft(content: Storage): Promise<void> {
  await content.put(PUBLISHED_KEY, manifestJson((await readDraft(content)).draft));
}

/** Discard changes: the Draft becomes a copy of the published document again; that Draft and its new ETag. */
export async function discardDraft(content: Storage): Promise<{ draft: Manifest; etag: string }> {
  const draft = await readPublished(content);
  await content.put(DRAFT_KEY, manifestJson(draft));
  return { draft, etag: (await content.getVersioned(DRAFT_KEY))!.etag };
}

/**
 * Sets a Book's printed Title (one for every Site language, so `locale` is ignored), or its Translated title or
 * description in one Site language, in the Draft read with `etag`; otherwise as `setSiteText`. Throws, writing
 * nothing, for an unknown slug or an empty printed Title.
 */
export async function setBookText(
  content: Storage,
  { slug, field, locale, value }: { slug: string; field: (typeof BOOK_FIELDS)[number]; locale: Locale; value: string },
  etag: string | null,
): Promise<{ etag: string } | 'conflict'> {
  const { draft } = await readDraft(content);
  if (!draft.books.some((b) => b.slug === slug)) throw new Error(`no Book ${slug}`);
  const edited = (b: Book): Book =>
    field === 'title'
      ? { ...b, title: value.trim() } // the schema refuses an empty one
      : { ...b, [field]: withText(b[field], locale, value) };
  return putDraft(content, { ...draft, books: draft.books.map((b) => (b.slug === slug ? edited(b) : b)) }, etag);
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
