// Server only: what Edit mode's Server Actions do, given the content store (the app binds it).
import { getOwner } from '@books/auth';
import { LOCALES } from '@books/books';
import { discardDraft, publishDraft, setBookText, setSiteText, type Storage } from '@books/books/node';

/** A piece of Owner text: the site's, or with `slug` a Book's (its printed Title ignores `locale`). */
export type SaveInput = {
  field: (typeof SITE_FIELDS)[number] | (typeof BOOK_FIELDS)[number];
  locale: (typeof LOCALES)[number];
  slug?: string;
  value: string;
  etag: string | null;
};
/** The Draft's new ETag, or a code the client maps to a message ("Edit mode" in docs/plan.md, Errors). */
export type SaveResult = { etag: string } | { error: 'conflict' | 'unauthorized' | 'failed' };

/** What Publish and Discard return: a code only. */
export type DoneResult = 'ok' | 'unauthorized' | 'failed';

const SITE_FIELDS = ['siteTitle', 'intro', 'endNote'] as const;
const BOOK_FIELDS = ['title', 'titleTranslation', 'description'] as const;
const has = (list: readonly string[], x: unknown) => list.includes(x as string);

/** Saves one piece of Owner text to the Draft, for a signed-in Owner only. `input` comes from the browser, so it is checked. */
export async function saveText(content: Storage, input: Partial<Record<keyof SaveInput, unknown>>): Promise<SaveResult> {
  if (!(await getOwner())) return { error: 'unauthorized' };
  const { field, locale, slug, value, etag } = input;
  const valid =
    ((has(SITE_FIELDS, field) && slug === undefined) || (has(BOOK_FIELDS, field) && typeof slug === 'string')) &&
    (LOCALES as readonly unknown[]).includes(locale) &&
    typeof value === 'string' &&
    (etag === null || typeof etag === 'string');
  if (!valid) return { error: 'failed' };
  try {
    const text = input as SaveInput;
    const saved = has(BOOK_FIELDS, field)
      ? await setBookText(content, text as Parameters<typeof setBookText>[1], text.etag)
      : await setSiteText(content, text as Parameters<typeof setSiteText>[1], text.etag);
    return saved === 'conflict' ? { error: 'conflict' } : saved;
  } catch {
    return { error: 'failed' };
  }
}

async function asOwner(work: () => Promise<void>): Promise<DoneResult> {
  if (!(await getOwner())) return 'unauthorized';
  try {
    await work();
    return 'ok';
  } catch {
    return 'failed';
  }
}

/** Publish, for a signed-in Owner only: the Draft becomes the published document. The app refreshes the public pages. */
export const publish = (content: Storage) => asOwner(() => publishDraft(content));

/** Discard changes, for a signed-in Owner only: the Draft goes back to the published document. */
export const discard = (content: Storage) => asOwner(() => discardDraft(content));
