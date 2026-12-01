// Usage: node scripts/seed.ts <originals-dir> <store-dir>
// Seeds placeholder Books: cuts web copies of each Cover and its Preview Pages into <store-dir>/public
// and writes the published manifest to <store-dir>/content/published.json. Originals past the Preview
// are never read (ADR-0004). Placeholders only: real Books never go in this repo.
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { manifestSchema, previewPageLimit, type Book } from '../src/index.ts';
import { PUBLISHED_KEY, folderStorage, processImage, unreferencedPublicFiles } from '../src/node.ts';

const [originalsDir, storeDir] = process.argv.slice(2);
if (!originalsDir || !storeDir) throw new Error('usage: seed.ts <originals-dir> <store-dir>');
const publicStore = folderStorage(join(storeDir, 'public'));
const content = folderStorage(join(storeDir, 'content'));

// placeholder-00 is the Cover, the rest are Pages in order (page-curl-placeholders).
const files = (await readdir(originalsDir)).filter((f) => /^placeholder-\d+\.svg$/.test(f)).sort();
const [coverFile, ...pageFiles] = files;
if (!coverFile) throw new Error(`no placeholder originals in ${originalsDir}`);

const BOOKS = [
  { slug: 'placeholder-one', language: 'ru', layout: 'single', previewCount: 2, title: 'Книга-заглушка' },
  { slug: 'placeholder-two', language: 'be', layout: 'spread', previewCount: 2, title: 'Кніга-заглушка' },
  { slug: 'placeholder-three', language: 'ru', layout: 'single', previewCount: 3, title: 'Ещё одна заглушка' },
] as const;

const updatedAt = new Date().toISOString();
const books: Book[] = [];
for (const [i, b] of BOOKS.entries()) {
  const image = async (file: string, id: string, scale = 1) => {
    const svg = (await readFile(join(originalsDir, file), 'utf8')).replace(
      /width="(\d+)" height="(\d+)"/,
      (_, w: string, h: string) => `width="${scale * Number(w)}" height="${scale * Number(h)}"`,
    );
    return processImage(Buffer.from(svg), { id, slug: b.slug, store: publicStore });
  };
  const pages = [];
  for (const [n, f] of pageFiles.slice(0, previewPageLimit(b)).entries()) pages.push(await image(f, `p${n + 1}`));
  books.push({
    id: `b${i + 1}`,
    ...b,
    status: 'published',
    titleTranslation: { en: `Placeholder Book ${i + 1}` },
    description: { en: 'A placeholder Book for development.', ru: 'Книга-заглушка для разработки.' },
    // placeholder-one's Cover original is declared at twice the size (the drawing is vector), so it alone also gets
    // a 4096 px copy (one, as AVIF at that size is slow); its Pages stop at 2048
    cover: await image(coverFile, 'cover', b.slug === 'placeholder-one' ? 2 : 1),
    pages,
    shelfOrder: i,
    updatedAt,
  });
}

const manifest = manifestSchema.parse({ version: 1, books });
await content.put(PUBLISHED_KEY, JSON.stringify(manifest, null, 2) + '\n');
console.log(`published ${books.length} Books, ${(await publicStore.list()).length} public files, to ${storeDir}`);

const stray = await unreferencedPublicFiles(content, publicStore);
if (stray.length) {
  console.error(`public store holds files the published manifest does not reference:\n${stray.join('\n')}`);
  process.exit(1);
}
