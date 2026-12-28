// Server only: what Edit mode's Server Actions do, given the content store (the app binds it).
import { getOwner } from '@books/auth';
import { LOCALES, type Book, type Locale, type Manifest } from '@books/books';
import {
  BOOK_FIELDS,
  SITE_FIELDS,
  discardDraft,
  publishDraft,
  setBookText,
  setSiteText,
  type Storage,
} from '@books/books/node';

/** A piece of Owner text: the site's, or with `slug` a Book's (its printed Title ignores `locale`). */
export type SaveInput = {
  field: (typeof SITE_FIELDS)[number] | (typeof BOOK_FIELDS)[number];
  locale: Locale;
  slug?: string;
  value: string;
  etag: string | null;
};
/** The Draft's new ETag, or a code the client maps to a message ("Edit mode" in docs/plan.md, Errors). */
export type SaveResult = { etag: string } | { error: 'conflict' | 'unauthorized' | 'failed' };

/** Why Publish or Discard did nothing. */
export type Refused = { error: 'unauthorized' | 'failed' };
/** What Publish returns. */
export type DoneResult = { ok: true } | Refused;
/** The published Owner text, as Discard brings it back into every field. */
export type PublishedTexts = Partial<Pick<Manifest, (typeof SITE_FIELDS)[number]>> & {
  books: Pick<Book, 'slug' | 'title' | 'titleTranslation' | 'description'>[];
};
/** What Discard returns: the Draft's new ETag and the published texts, so the page shows them with no reload. */
export type DiscardResult = { etag: string; texts: PublishedTexts } | Refused;

const isIn = <T>(list: readonly T[], x: unknown): x is T => list.includes(x as T);

/** Saves one piece of Owner text to the Draft, for a signed-in Owner only. `input` comes from the browser, so it is checked. */
export async function saveText(
  content: Storage,
  input: Partial<Record<keyof SaveInput, unknown>>,
): Promise<SaveResult> {
  if (!(await getOwner())) return { error: 'unauthorized' };
  const { field, locale, slug, value, etag } = input;
  if (!isIn(LOCALES, locale) || typeof value !== 'string' || !(etag === null || typeof etag === 'string'))
    return { error: 'failed' };
  try {
    let saved: { etag: string } | 'conflict';
    if (isIn(BOOK_FIELDS, field) && typeof slug === 'string')
      saved = await setBookText(content, { slug, field, locale, value }, etag);
    else if (isIn(SITE_FIELDS, field) && slug === undefined)
      saved = await setSiteText(content, { field, locale, value }, etag);
    else return { error: 'failed' };
    return saved === 'conflict' ? { error: 'conflict' } : saved;
  } catch {
    return { error: 'failed' };
  }
}

async function asOwner<T>(work: () => Promise<T>): Promise<T | Refused> {
  if (!(await getOwner())) return { error: 'unauthorized' };
  try {
    return await work();
  } catch {
    return { error: 'failed' };
  }
}

/** Publish, for a signed-in Owner only: the Draft becomes the published document. The app refreshes the public pages. */
export const publish = (content: Storage): Promise<DoneResult> =>
  asOwner(async () => {
    await publishDraft(content);
    return { ok: true } as const;
  });

/** Discard changes, for a signed-in Owner only: the Draft goes back to the published document. */
export const discard = (content: Storage): Promise<DiscardResult> =>
  asOwner(async () => {
    const { draft, etag } = await discardDraft(content);
    const { siteTitle, intro, endNote, copyright, podcasts } = draft;
    const books = draft.books.map(({ slug, title, titleTranslation, description }) => ({
      slug,
      title,
      titleTranslation,
      description,
    }));
    return { etag, texts: { siteTitle, intro, endNote, copyright, podcasts, books } };
  });
