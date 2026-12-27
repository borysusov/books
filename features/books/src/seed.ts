import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  bookJsonSchema,
  LOCALES,
  manifestSchema,
  siteJsonSchema,
  storedManifestSchema,
  previewPageLimit,
  referencedKeys,
  type Book,
  type Crop,
  type Manifest,
  type PageImage,
  type SiteJson,
} from './manifest.ts';
import { DRAFT_KEY, PUBLISHED_KEY, readDraft, readPublished, unreferencedPublicFiles } from './published.ts';
import { backSpine, mainColour, multiply, processImage, spineBand } from './images.ts';
import { openStore } from './r2.ts';
import type { Storage } from './storage.ts';

/** Names in a folder, in name order, without hidden files such as `.DS_Store`. */
const visible = async (dir: string, dirs: boolean) =>
  (await readdir(dir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.') && e.isDirectory() === dirs)
    .map((e) => e.name)
    .sort();

/**
 * The site text a store gets when it has none: the site title and intro the dictionaries held before #78, and a
 * placeholder End card note (#73), © line (#151) and Podcasts link text (#156) until the Owners write theirs in Edit mode.
 */
const SITE_TEXT = {
  siteTitle: { ru: 'Книги', be: 'Кнігі', pl: 'Książki', en: 'Books' },
  intro: {
    ru: 'Иллюстрированные книги для детей.',
    be: 'Ілюстраваныя кнігі для дзяцей.',
    pl: 'Ilustrowane książki dla dzieci.',
    en: 'Illustrated picture books for children.',
  },
  endNote: {
    ru: 'Каждая книга сначала была нарисована и написана, а потом напечатана в твёрдой обложке.',
    be: 'Кожная кніга спачатку была намаляваная і напісаная, а потым надрукаваная ў цвёрдай вокладцы.',
    pl: 'Każda książka została najpierw narysowana i napisana, a potem wydrukowana w twardej oprawie.',
    en: 'Each Book was drawn and written first, then printed as a hardcover.',
  },
  copyright: {
    ru: '© Издательство · Автор',
    be: '© Выдавецтва · Аўтар',
    pl: '© Wydawnictwo · Autor',
    en: '© Publisher · Author',
  },
  podcasts: { ru: 'Подкасты ↗', be: 'Падкасты ↗', pl: 'Podcasty ↗', en: 'Podcasts ↗' },
};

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

const write = (content: Storage, key: string, doc: Manifest) => content.put(key, JSON.stringify(doc, null, 2) + '\n');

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

/**
 * Fill a store (`openStore`: a folder or `r2`) from Book folders (`<originals>/<slug>/book.json` + `pages/`, the first
 * Page file being the Cover, + `pastedown.*` and `back-cover.*`) and the optional `<originals>/site.json` (`siteJsonSchema`): web copies of
 * the Cover, the Preview Pages, the Pastedown and the Back cover into `<store>/public`, and the Draft and the published manifest into
 * `<store>/content`, each merged with the text already there (`withStoreText`).
 * Web copies the previous documents referenced and the new ones do not are removed. A Book in the store
 * with no folder stops the seed before anything is written. A thin line of another colour along an edge of a Page, the
 * Cover included, is a warning (#410), as is a picture without a description (#438), or filled when it is a hair of paper (`EdgeLine`). Page files past the Preview are never opened (ADR-0004).
 */
export async function seed(originalsDir: string, storeDir: string): Promise<void> {
  const { content, publicStore } = openStore(storeDir);
  // An old store's documents have no site title yet: read them as stored, and `withStoreText` fills it.
  const [published, draft] = [
    await readPublished(content, storedManifestSchema),
    await readDraft(content, storedManifestSchema),
  ];
  const updatedAt = new Date().toISOString();
  const site = await readSiteJson(originalsDir);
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

  for (const {
    dir,
    details: { paperTint, crops = {}, sides = {}, texts = {}, ...details },
  } of folders) {
    const [coverFile, ...pageFiles] = await visible(join(dir, 'pages'), false);
    if (!coverFile) throw new Error(`no Page files in ${join(dir, 'pages')}`);
    const read = (file: string) => readFile(join(dir, 'pages', file));
    const image = async (
      original: Buffer,
      id: string,
      name: string,
      extra: { thumbs?: boolean; phone?: Pick<Crop, 'from' | 'to'>[] } = {},
    ) => ({
      ...(await processImage(original, {
        id,
        slug: details.slug,
        store: publicStore,
        ...extra,
        tint: paperTint,
        onEdgeLine: ({ side, width, colour, paper }) => {
          const line = `${details.slug}, ${name}: a line of ${width} px in ${colour} along the ${side} edge`;
          if (paper) console.log(`${line}: paper past the art, filled with the art beside it`);
          else console.warn(`warning: ${line}. Look at it on the site before a Release: is it the art's own?`);
        },
      })),
      ...texts[id],
    });

    const pages = [];
    for (const [i, f] of pageFiles.slice(0, previewPageLimit(details)).entries()) {
      const n = i + 1;
      const own = crops[n];
      if (own) checkCrops(`${details.slug}, Page ${n}`, own);
      else console.warn(`warning: ${details.slug}, Page ${n} has no Crop: a phone shows it whole`);
      if (own && texts[`p${n}`]?.words && !own.some((c) => c.wordsAt))
        console.warn(
          `warning: ${details.slug}, Page ${n} has words and no Crop's \`wordsAt\`: a browser's bar may cover them`,
        );
      const page = await image(await read(f), `p${n}`, `Page ${n}`, { phone: own ?? [WHOLE] });
      const [left, right] = (sides[n] ?? [null, null]).map((c) => c && multiply(c, paperTint ?? '#ffffff'));
      const [leftSeen, rightSeen] = page.sides!;
      pages.push({
        ...page,
        sides: [left ?? leftSeen, right ?? rightSeen] as [string, string],
        ...(own && { crops: own }),
      });
    }
    /** The image beside the Pages folder (`<id>.*`); without one, a warning that says what the Book then lacks. */
    const fileBeside = async (id: string) => (await visible(dir, false)).find((f) => f.startsWith(`${id}.`));
    const beside = async (id: string, name: string, lacks: string) => {
      const file = await fileBeside(id);
      if (file) return image(await readFile(join(dir, file)), id, name, id === 'pastedown' ? { phone: [WHOLE] } : {});
      console.warn(`warning: ${details.slug} has no ${name}, so ${lacks}: import its Print PDF again`);
    };
    const pastedown = await beside('pastedown', 'Pastedown', 'its End card is plain');
    const backCover = await beside('back-cover', 'Back cover', 'it does not close at the end');
    const original = await read(coverFile);
    // Tones and spine band as the tinted Cover and Back cover show them: found on the Originals, then multiplied by the tint.
    const main = await mainColour(original);
    const band = await spineBand(original, main);
    const backFile = await fileBeside('back-cover');
    const back = backFile && (await readFile(join(dir, backFile)));
    const backBand = back && (await backSpine(back, main));
    const tinted = (c: string) => (paperTint ? multiply(c, paperTint) : c);
    const tone = tinted(main);
    const backTone = back && tinted(await mainColour(back));
    const spine = band && { ...band, colour: tinted(band.colour) };
    const cover = await image(original, 'cover', 'Cover', { thumbs: true });
    const described = (p: PageImage) => LOCALES.every((l) => p.alt?.[l]);
    const undescribed = [
      ...[cover, ...pages].flatMap((p, n) => (described(p) ? [] : n ? `Page ${n}` : 'Cover')),
      ...(backCover && !described(backCover) ? ['Back cover'] : []),
    ];
    if (undescribed.length)
      console.warn(
        `warning: ${details.slug}'s book.json has no description for a screen reader in every Site language: ${undescribed.join(', ')}`,
      );
    books.push({
      ...details,
      cover,
      pages,
      ...(pastedown && { pastedown }),
      ...(backCover && { backCover }),
      updatedAt,
      tone,
      ...(backTone && { backTone }),
      ...(spine && { spine }),
      ...(backBand && { backSpineWidth: backBand.width }),
      ...(backBand && backBand.side === 'left' && { backSpineSide: 'left' as const }),
    });
  }

  const next = withStoreText(published, books, site);
  await write(content, PUBLISHED_KEY, next);
  await write(content, DRAFT_KEY, withStoreText(draft, books, site));
  const kept = referencedKeys(next);
  for (const key of new Set([...referencedKeys(published), ...referencedKeys(draft)]))
    if (!kept.has(key)) await publicStore.delete(key);
  console.log(`published ${books.length} Books, ${(await publicStore.list()).length} public files, to ${storeDir}`);

  const stray = await unreferencedPublicFiles(content, publicStore);
  if (stray.length)
    throw new Error(`public store holds files the published manifest does not reference:\n${stray.join('\n')}`);
}
