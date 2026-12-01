import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { bookJsonSchema, manifestSchema, previewPageLimit, type Book } from './manifest.ts';
import { PUBLISHED_KEY, unreferencedPublicFiles } from './published.ts';
import { processImage } from './images.ts';
import { folderStorage } from './storage.ts';

/** Names in a folder, in name order, without hidden files such as `.DS_Store`. */
const visible = async (dir: string, dirs: boolean) =>
  (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.') && e.isDirectory() === dirs)
    .map((e) => e.name)
    .sort();

/**
 * Fill a store from Book folders (`<originals>/<slug>/book.json` + `pages/`, the first Page file being
 * the Cover): web copies of the Cover and the Preview Pages into `<store>/public`, and the published
 * manifest into `<store>/content`. Files past the Preview are never opened (ADR-0004).
 */
export async function seed(originalsDir: string, storeDir: string): Promise<void> {
  const publicStore = folderStorage(join(storeDir, 'public'));
  const content = folderStorage(join(storeDir, 'content'));
  const updatedAt = new Date().toISOString();
  const books: Book[] = [];

  for (const folder of await visible(originalsDir, true)) {
    const dir = join(originalsDir, folder);
    const parsed = bookJsonSchema.safeParse(JSON.parse(await readFile(join(dir, 'book.json'), 'utf8')));
    if (!parsed.success) throw new Error(`invalid ${join(dir, 'book.json')}:\n${z.prettifyError(parsed.error)}`);
    const details = parsed.data;

    const [coverFile, ...pageFiles] = await visible(join(dir, 'pages'), false);
    if (!coverFile) throw new Error(`no Page files in ${join(dir, 'pages')}`);
    const image = async (file: string, id: string) =>
      processImage(await readFile(join(dir, 'pages', file)), { id, slug: details.slug, store: publicStore });

    const pages = [];
    for (const [n, f] of pageFiles.slice(0, previewPageLimit(details)).entries()) pages.push(await image(f, `p${n + 1}`));
    books.push({ ...details, cover: await image(coverFile, 'cover'), pages, updatedAt });
  }

  await content.put(PUBLISHED_KEY, JSON.stringify(manifestSchema.parse({ version: 1, books }), null, 2) + '\n');
  console.log(`published ${books.length} Books, ${(await publicStore.list()).length} public files, to ${storeDir}`);

  const stray = await unreferencedPublicFiles(content, publicStore);
  if (stray.length) throw new Error(`public store holds files the published manifest does not reference:\n${stray.join('\n')}`);
}
