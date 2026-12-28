import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  bookJsonSchema,
  LOCALES,
  manifestSchema,
  siteJsonSchema,
  previewPageLimit,
  referencedKeys,
  type Book,
  type Crop,
  type Manifest,
  type Page,
  type PageImage,
  type SiteJson,
} from './manifest.ts';
import {
  DRAFT_KEY,
  manifestJson,
  PUBLISHED_KEY,
  readDraft,
  readPublished,
  unreferencedPublicFiles,
} from './published.ts';
import type { EdgeLine } from './edges.ts';
import { processImage } from './images.ts';
import { backSpine, mainColour, multiply, spineBand } from './picture-colours.ts';
import { openStore } from './r2.ts';
import { SITE_TEXT } from './site-text.ts';
import type { Storage } from './storage.ts';

/** Names in a folder, in name order, without hidden files such as `.DS_Store`. */
const visible = async (dir: string, dirs: boolean) =>
  (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.') && e.isDirectory() === dirs)
    .map((e) => e.name)
    .sort();

/**
 * `doc` with the imported Books, each keeping the Title, Translated titles and description `doc` already
 * has for its slug, and `doc`'s site text (`SITE_TEXT` for each piece it has none of): the store owns the
 * text, the seed owns the images with their texts for a screen reader (#438) and the settings (ADR-0008), the site-wide
 * ones from `site`.
 */
const withStoreText = (doc: Manifest, books: Book[], site: SiteJson): Manifest =>
  manifestSchema.parse({
    ...SITE_TEXT,
    ...doc,
    podcastsUrl: site.podcastsUrl,
    instagramUrl: site.instagramUrl,
    logo: site.logo,
    books: books.map((b) => {
      const stored = doc.books.find((s) => s.slug === b.slug);
      return stored
        ? { ...b, title: stored.title, titleTranslation: stored.titleTranslation, description: stored.description }
        : b;
    }),
  });

/** How far a Crop may reach past its Page, a share of the Page's width: a little air beside words at the edge. */
const CROP_MARGIN = 0.05;

const WHOLE = { from: 0, to: 1 };

/** Stops the seed at a Crop that shows nothing, or too much of what is not the Page. */
function checkCrops(name: string, crops: Crop[]): void {
  for (const { from, to, wordsAt, column } of crops) {
    const crop = `${name}: the Crop from ${from} to ${to}`;
    if (to <= from) throw new Error(`${crop} is empty`);
    if (from < -CROP_MARGIN || to > 1 + CROP_MARGIN)
      throw new Error(`${crop} reaches more than ${CROP_MARGIN} past the Page`);
    if (wordsAt && wordsAt[1] <= wordsAt[0]) throw new Error(`${crop} has its words end before they start`);
    if (column && column.to <= column.from) throw new Error(`${crop} has an empty column of words`);
    if (column && column.to > (column.limit ?? 1))
      throw new Error(`${crop} has a column of words wider than its limit`);
  }
}

/** `<originals>/site.json`, the site-wide settings; none when the file is missing. */
async function readSiteJson(originalsDir: string): Promise<SiteJson> {
  const file = join(originalsDir, 'site.json');
  const raw = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) =>
    e.code === 'ENOENT' ? '{}' : Promise.reject(e),
  );
  const parsed = siteJsonSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) throw new Error(`invalid ${file}:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/** The Book folders in `originalsDir`. `details` go into the manifest as they are; the rest is for the seed only. */
async function readBookFolders(originalsDir: string) {
  const folders = [];
  for (const name of await visible(originalsDir, true)) {
    const dir = join(originalsDir, name);
    const file = join(dir, 'book.json');
    const parsed = bookJsonSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
    if (!parsed.success) throw new Error(`invalid ${file}:\n${z.prettifyError(parsed.error)}`);
    const { paperTint, crops = {}, phoneCrops = {}, sides = {}, texts = {}, ...details } = parsed.data;
    folders.push({ dir, details, paperTint, crops, phoneCrops, sides, texts });
  }
  return folders;
}
type BookFolder = Awaited<ReturnType<typeof readBookFolders>>[number];

/** A Book's folder gone from the originals would drop it, and its edited text, from the site: stop instead. */
function refuseLostBooks(stored: Book[], folders: BookFolder[], originalsDir: string): void {
  const imported = new Set(folders.map((f) => f.details.slug));
  const missing = [...new Set(stored.map((b) => b.slug))].filter((slug) => !imported.has(slug));
  if (missing.length) throw new Error(`the store has Books with no folder in ${originalsDir}: ${missing.join(', ')}`);
}

/** Says what was done about a thin line along an edge of a picture: paper is filled, any other colour is the Owner's to look at. */
function reportEdgeLine(name: string, { side, width, colour, paper }: EdgeLine): void {
  const line = `${name}: a line of ${width} px in ${colour} along the ${side} edge`;
  if (paper) console.log(`${line}: paper past the art, filled with the art beside it`);
  else console.warn(`warning: ${line}. Look at it on the site before a Release: is it the art's own?`);
}

/** Cuts a picture's Web copies into the public store. `id` is its name in `book.json`'s texts, `name` its name in a warning. */
async function addPicture(
  { details, paperTint, texts }: BookFolder,
  publicStore: Storage,
  original: Buffer,
  { id, name, ...extra }: { id: string; name: string; thumbs?: boolean; phone?: Pick<Crop, 'from' | 'to'>[] },
): Promise<PageImage> {
  const image = await processImage(original, {
    id,
    slug: details.slug,
    store: publicStore,
    ...extra,
    tint: paperTint,
    onEdgeLine: (line) => reportEdgeLine(`${details.slug}, ${name}`, line),
  });
  return { ...image, ...texts[id] };
}

/** A phone's own picture of Page `n`, `phone/<its file>`, where `book.json` has Crops for it. */
async function addPhonePicture(folder: BookFolder, publicStore: Storage, n: number): Promise<PageImage | undefined> {
  const crops = folder.phoneCrops[n];
  if (!crops) return;
  const name = `Page ${n} on a phone`;
  checkCrops(`${folder.details.slug}, ${name}`, crops);
  const original = await readFile(join(folder.dir, 'phone', `${String(n).padStart(3, '0')}.png`));
  return { ...(await addPicture(folder, publicStore, original, { id: `phone-p${n}`, name, phone: crops })), crops };
}

/** The Preview Pages with their Crops and side colours. Page files past the Preview are never opened (ADR-0004). */
async function addPages(folder: BookFolder, publicStore: Storage, pageFiles: string[]): Promise<Page[]> {
  const { dir, details, paperTint, crops, sides, texts } = folder;
  const pages = [];
  for (const [i, file] of pageFiles.slice(0, previewPageLimit(details)).entries()) {
    const n = i + 1;
    const name = `${details.slug}, Page ${n}`;
    const own = crops[n];
    if (own) checkCrops(name, own);
    else console.warn(`warning: ${name} has no Crop: a phone shows it whole`);
    if (own && texts[`p${n}`]?.words && !own.some((c) => c.wordsAt))
      console.warn(`warning: ${name} has words and no Crop's \`wordsAt\`: a browser's bar may cover them`);

    const original = await readFile(join(dir, 'pages', file));
    const page = await addPicture(folder, publicStore, original, {
      id: `p${n}`,
      name: `Page ${n}`,
      phone: own ?? [WHOLE],
    });
    // a side colour chosen by eye goes before the one seen in the picture, which has the Paper tint already
    const [left, right] = (sides[n] ?? [null, null]).map((c) => c && multiply(c, paperTint ?? '#ffffff'));
    const [leftSeen, rightSeen] = page.sides!;
    const phone = await addPhonePicture(folder, publicStore, n);
    pages.push({
      ...page,
      sides: [left ?? leftSeen, right ?? rightSeen] as [string, string],
      ...(own && { crops: own }),
      ...(phone && { phone }),
    });
  }
  return pages;
}

/** The picture beside the Pages folder (`<id>.*`); without one, a warning that says what the Book then lacks. */
async function readBeside({ dir, details }: BookFolder, id: string, name: string, lacks: string) {
  const file = (await visible(dir, false)).find((f) => f.startsWith(`${id}.`));
  if (file) return readFile(join(dir, file));
  console.warn(`warning: ${details.slug} has no ${name}, so ${lacks}: import its Print PDF again`);
}

/** The Board's colours and spine bands: found on the Originals, then multiplied by the Paper tint, as the Web copies are. */
async function boardLook(cover: Buffer, back: Buffer | undefined, paperTint: string | undefined) {
  const tinted = (colour: string) => (paperTint ? multiply(colour, paperTint) : colour);
  const main = await mainColour(cover);
  const band = await spineBand(cover, main);
  const backBand = back && (await backSpine(back, main));
  return {
    tone: tinted(main),
    ...(back && { backTone: tinted(await mainColour(back)) }),
    ...(band && { spine: { ...band, colour: tinted(band.colour) } }),
    ...(backBand && { backSpineWidth: backBand.width }),
    ...(backBand?.side === 'left' && { backSpineSide: 'left' as const }),
  };
}

/** Names the pictures without a description for a screen reader in every Site language (#438). */
function warnUndescribed(slug: string, cover: PageImage, pages: PageImage[], backCover?: PageImage): void {
  const described = (p: PageImage) => LOCALES.every((l) => p.alt?.[l]);
  const undescribed = [];
  if (!described(cover)) undescribed.push('Cover');
  for (const [i, page] of pages.entries()) if (!described(page)) undescribed.push(`Page ${i + 1}`);
  if (backCover && !described(backCover)) undescribed.push('Back cover');
  if (undescribed.length)
    console.warn(
      `warning: ${slug}'s book.json has no description for a screen reader in every Site language: ${undescribed.join(', ')}`,
    );
}

/** Cuts all of a Book's pictures into the public store; the Book for the manifest. */
async function buildBook(folder: BookFolder, publicStore: Storage, updatedAt: string): Promise<Book> {
  const { dir, details, paperTint } = folder;
  const [coverFile, ...pageFiles] = await visible(join(dir, 'pages'), false);
  if (!coverFile) throw new Error(`no Page files in ${join(dir, 'pages')}`);

  const pages = await addPages(folder, publicStore, pageFiles);

  const pastedownFile = await readBeside(folder, 'pastedown', 'Pastedown', 'its End card is plain');
  const pastedown =
    pastedownFile &&
    (await addPicture(folder, publicStore, pastedownFile, { id: 'pastedown', name: 'Pastedown', phone: [WHOLE] }));

  const backFile = await readBeside(folder, 'back-cover', 'Back cover', 'it does not close at the end');
  const backCover =
    backFile && (await addPicture(folder, publicStore, backFile, { id: 'back-cover', name: 'Back cover' }));

  const original = await readFile(join(dir, 'pages', coverFile));
  const look = await boardLook(original, backFile, paperTint);
  const cover = await addPicture(folder, publicStore, original, { id: 'cover', name: 'Cover', thumbs: true });

  warnUndescribed(details.slug, cover, pages, backCover);
  return {
    ...details,
    cover,
    pages,
    ...(pastedown && { pastedown }),
    ...(backCover && { backCover }),
    updatedAt,
    ...look,
  };
}

/**
 * Fills a store (`openStore`: a folder or `r2`) from the Book folders in `originalsDir`: `<slug>/book.json`, `<slug>/pages/`
 * with the Cover first, `<slug>/phone/` with a phone's own
 * pictures of Pages, `<slug>/pastedown.*` and `<slug>/back-cover.*`; and from its optional `site.json`.
 * The Web copies go into the public store, the Draft and the published manifest into the content store. The store keeps
 * its own text (`withStoreText`), and Web copies that nothing uses any more are removed.
 */
export async function seed(originalsDir: string, storeDir: string): Promise<void> {
  const { content, publicStore } = openStore(storeDir);
  const [published, draft] = [await readPublished(content), (await readDraft(content)).draft];
  const updatedAt = new Date().toISOString();
  const site = await readSiteJson(originalsDir);
  const folders = await readBookFolders(originalsDir);
  refuseLostBooks([...published.books, ...draft.books], folders, originalsDir);

  const books: Book[] = [];
  for (const folder of folders) books.push(await buildBook(folder, publicStore, updatedAt));

  const next = withStoreText(published, books, site);
  await content.put(PUBLISHED_KEY, manifestJson(next));
  await content.put(DRAFT_KEY, manifestJson(withStoreText(draft, books, site)));

  const kept = referencedKeys(next);
  for (const key of new Set([...referencedKeys(published), ...referencedKeys(draft)]))
    if (!kept.has(key)) await publicStore.delete(key);
  console.log(`published ${books.length} Books, ${(await publicStore.list()).length} public files, to ${storeDir}`);

  const stray = await unreferencedPublicFiles(content, publicStore);
  if (stray.length)
    throw new Error(`public store holds files the published manifest does not reference:\n${stray.join('\n')}`);
}
