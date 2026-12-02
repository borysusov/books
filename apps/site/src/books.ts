import { draftDiffers, folderStorage, readDraftForEdit, readPublished, shelfBooks } from '@books/books/node';
import { cacheTag } from 'next/cache';
import { resolve } from 'node:path';

// ponytail: a local folder store (filled by `pnpm --filter @books/books seed`) until R2 arrives with the deploy (#6).
const store = resolve(/*turbopackIgnore: true*/ process.env.BOOKS_STORE ?? '../../features/books/.store');
export const content = folderStorage(resolve(store, 'content'));
export const publicStore = folderStorage(resolve(store, 'public'));

/** The Books on the Shelf; Publish refreshes them with `updateTag('published')`. */
export async function getShelf() {
  'use cache';
  cacheTag('published');
  return shelfBooks(content);
}

/** A published Book by slug, or undefined. */
export async function getBook(slug: string) {
  return (await getShelf()).find((b) => b.slug === slug);
}

/** The published site title, intro and End card note, per Site language. */
export async function getSiteText() {
  'use cache';
  cacheTag('published');
  const { siteTitle = {}, intro = {}, endNote = {} } = await readPublished(content);
  return { siteTitle, intro, endNote };
}

/** Edit mode: the Draft, the ETag it was read with and whether it differs from the published document; never cached. */
export async function getDraft() {
  const [draft, differs] = await Promise.all([readDraftForEdit(content), draftDiffers(content)]);
  return { ...draft, differs };
}
