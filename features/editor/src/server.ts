// Server only: what Edit mode's Server Actions do, given the content store (the app binds it).
import { getOwner } from '@books/auth';
import { LOCALES } from '@books/books';
import { discardDraft, publishDraft, setSiteText, type Storage } from '@books/books/node';

export type SaveInput = { field: 'siteTitle' | 'intro'; locale: (typeof LOCALES)[number]; value: string; etag: string | null };
/** The Draft's new ETag, or a code the client maps to a message ("Edit mode" in docs/plan.md, Errors). */
export type SaveResult = { etag: string } | { error: 'conflict' | 'unauthorized' | 'failed' };

/** What Publish and Discard return: a code only. */
export type DoneResult = 'ok' | 'unauthorized' | 'failed';

const FIELDS: readonly unknown[] = ['siteTitle', 'intro'];

/** Saves one piece of Owner text to the Draft, for a signed-in Owner only. `input` comes from the browser, so it is checked. */
export async function saveText(content: Storage, input: Record<keyof SaveInput, unknown>): Promise<SaveResult> {
  if (!(await getOwner())) return { error: 'unauthorized' };
  const { field, locale, value, etag } = input;
  const valid =
    FIELDS.includes(field) &&
    (LOCALES as readonly unknown[]).includes(locale) &&
    typeof value === 'string' &&
    (etag === null || typeof etag === 'string');
  if (!valid) return { error: 'failed' };
  try {
    const saved = await setSiteText(content, input as SaveInput, etag);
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
