import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { bookJsonSchema, manifestSchema, storedManifestSchema, previewPageLimit, referencedKeys, type Book, type Manifest } from './manifest.ts';
import { DRAFT_KEY, PUBLISHED_KEY, readDraft, readPublished, unreferencedPublicFiles } from './published.ts';
import { processImage } from './images.ts';
import { folderStorage, type Storage } from './storage.ts';

/** Names in a folder, in name order, without hidden files such as `.DS_Store`. */
const visible = async (dir: string, dirs: boolean) =>
  (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.') && e.isDirectory() === dirs)
    .map((e) => e.name)
    .sort();

/** The site title and intro a store gets when it has none: the text the dictionaries held before #78. */
const SITE_TEXT = {
  siteTitle: { ru: 'Книги', be: 'Кнігі', pl: 'Książki', en: 'Books' },
  intro: {
    ru: 'Иллюстрированные книги для детей.',
    be: 'Ілюстраваныя кнігі для дзяцей.',
    pl: 'Ilustrowane książki dla dzieci.',
    en: 'Illustrated picture books for children.',
  },
};

/**
 * `doc` with the imported Books, each keeping the Title, Translated titles and description `doc` already
 * has for its slug, and `doc`'s site title and intro (`SITE_TEXT` when it has none): the store owns the
 * text, the seed owns the images and settings (ADR-0008).
 */
const withStoreText = (doc: Manifest, books: Book[]): Manifest =>
  manifestSchema.parse({
    ...SITE_TEXT,
    ...doc,
    books: books.map((b) => {
      const stored = doc.books.find((s) => s.slug === b.slug);
      return stored ? { ...b, title: stored.title, titleTranslation: stored.titleTranslation, description: stored.description } : b;
    }),
  });

const write = (content: Storage, key: string, doc: Manifest) => content.put(key, JSON.stringify(doc, null, 2) + '\n');

/**
 * Fill a store from Book folders (`<originals>/<slug>/book.json` + `pages/`, the first Page file being
 * the Cover): web copies of the Cover and the Preview Pages into `<store>/public`, and the Draft and the
 * published manifest into `<store>/content`, each merged with the text already there (`withStoreText`).
 * Web copies the previous documents referenced and the new ones do not are removed. A Book in the store
 * with no folder stops the seed before anything is written. Files past the Preview are never opened (ADR-0004).
 */
export async function seed(originalsDir: string, storeDir: string): Promise<void> {
  const publicStore = folderStorage(join(storeDir, 'public'));
  const content = folderStorage(join(storeDir, 'content'));
  // An old store's documents have no site title yet: read them as stored, and `withStoreText` fills it.
  const [published, draft] = [await readPublished(content, storedManifestSchema), await readDraft(content, storedManifestSchema)];
  const updatedAt = new Date().toISOString();
  const books: Book[] = [];

  const folders = [];
  for (const folder of await visible(originalsDir, true)) {
    const dir = join(originalsDir, folder);
    const parsed = bookJsonSchema.safeParse(JSON.parse(await readFile(join(dir, 'book.json'), 'utf8')));
    if (!parsed.success) throw new Error(`invalid ${join(dir, 'book.json')}:\n${z.prettifyError(parsed.error)}`);
    folders.push({ dir, details: parsed.data });
  }

  // A Book's folder gone from the originals would drop it, and its edited text, from the site: refuse instead.
  const imported = new Set(folders.map((f) => f.details.slug));
  const missing = [...new Set([...published.books, ...draft.books].map((b) => b.slug))].filter((s) => !imported.has(s));
  if (missing.length) throw new Error(`the store has Books with no folder in ${originalsDir}: ${missing.join(', ')}`);

  for (const { dir, details } of folders) {
    const [coverFile, ...pageFiles] = await visible(join(dir, 'pages'), false);
    if (!coverFile) throw new Error(`no Page files in ${join(dir, 'pages')}`);
    const image = async (file: string, id: string, thumbs = false) =>
      processImage(await readFile(join(dir, 'pages', file)), { id, slug: details.slug, store: publicStore, thumbs });

    const pages = [];
    for (const [n, f] of pageFiles.slice(0, previewPageLimit(details)).entries()) pages.push(await image(f, `p${n + 1}`));
    books.push({ ...details, cover: await image(coverFile, 'cover', true), pages, updatedAt });
  }

  const next = withStoreText(published, books);
  await write(content, PUBLISHED_KEY, next);
  await write(content, DRAFT_KEY, withStoreText(draft, books));
  const kept = referencedKeys(next);
  for (const key of new Set([...referencedKeys(published), ...referencedKeys(draft)])) if (!kept.has(key)) await publicStore.delete(key);
  console.log(`published ${books.length} Books, ${(await publicStore.list()).length} public files, to ${storeDir}`);

  const stray = await unreferencedPublicFiles(content, publicStore);
  if (stray.length) throw new Error(`public store holds files the published manifest does not reference:\n${stray.join('\n')}`);
}
