import type { Book, PageImage } from '@books/books';
import { openStore, readDraft, readPublished, shelfBooks } from '@books/books/node';
import { cacheTag } from 'next/cache';
import { resolve } from 'node:path';

// `r2` in production (docs/plan.md, "Deploy"); in development a local folder, by default the placeholder store
// copied by `pnpm --filter @books/books seed`. Production writes nothing to disk (Railway's is ephemeral).
const spec = process.env.BOOKS_STORE ?? '../../features/books/.store';
export const { content, publicStore } = openStore(spec === 'r2' ? spec : resolve(/*turbopackIgnore: true*/ spec));

// Web copies load straight from the public bucket's domain in production; unset, from `app/books/[...key]`.
const filesUrl = process.env.PUBLIC_FILES_URL ?? '';
const atFiles = (img: PageImage): PageImage => {
  const at = (v: PageImage['variants'][number]) => ({ ...v, avif: filesUrl + v.avif, webp: filesUrl + v.webp });
  return { ...img, variants: img.variants.map(at), ...(img.thumbs && { thumbs: img.thumbs.map(at) }) };
};
const withFilesUrl = (b: Book): Book => ({
  ...b,
  cover: atFiles(b.cover),
  pages: b.pages.map((p) => ({ ...atFiles(p), ...(p.phone && { phone: atFiles(p.phone) }) })),
  ...(b.pastedown && { pastedown: atFiles(b.pastedown) }),
  ...(b.backCover && { backCover: atFiles(b.backCover) }),
});

/** The Books on the Shelf; Publish refreshes them with `updateTag('published')`. */
export async function getShelf() {
  'use cache';
  cacheTag('published');
  return (await shelfBooks(content)).map(withFilesUrl);
}

/** A published Book by slug, or undefined. */
export async function getBook(slug: string) {
  return (await getShelf()).find((b) => b.slug === slug);
}

/** The published site title, intro, End card note, © line and Podcasts link text, per Site language, the Podcasts and Instagram link URLs, and the logo. */
export async function getSiteText() {
  'use cache';
  cacheTag('published');
  const {
    siteTitle = {},
    intro = {},
    endNote = {},
    copyright = {},
    podcasts = {},
    podcastsUrl,
    instagramUrl,
    logo,
  } = await readPublished(content);
  return { siteTitle, intro, endNote, copyright, podcasts, podcastsUrl, instagramUrl, logo };
}

/** Edit mode: the Draft, the ETag it was read with, whether it differs from the published document and its Shelf; never cached. */
export async function getDraft() {
  const { shelf, ...draft } = await readDraft(content);
  return { ...draft, shelf: shelf.map(withFilesUrl) };
}
