// Usage: node scripts/shapes.ts <store-dir>   (the Owner's private folder: `originals/`, `content/`)
// Writes the shapes file, `shapes.json` in this package (#272): per real Book in Shelf order only numbers and flags, so
// the placeholder Books (scripts/placeholders.ts) take the real Books' shapes. No title, slug, text or image from a real
// Book goes in it. Which text fields are filled, per Site language, comes from the published manifest, where Edit mode
// saves them; sizes and Paper tint from the Book folders.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { bookJsonSchema, storedManifestSchema } from '../src/index.ts';

const [storeDir] = process.argv.slice(2);
if (!storeDir) throw new Error('usage: shapes.ts <store-dir>');
const out = new URL('../shapes.json', import.meta.url);

const visible = async (dir: string) => (await readdir(dir)).filter((f) => !f.startsWith('.')).sort();
const size = async (file: string) => {
  const { width, height } = await sharp(file, { limitInputPixels: false }).metadata();
  return [width, height];
};

const { books } = storedManifestSchema.parse(
  JSON.parse(await readFile(join(storeDir, 'content', 'published.json'), 'utf8')),
);
const shapes = [];
for (const published of books.toSorted((a, b) => a.shelfOrder - b.shelfOrder)) {
  const dir = join(storeDir, 'originals', published.slug);
  const book = bookJsonSchema.parse(JSON.parse(await readFile(join(dir, 'book.json'), 'utf8')));
  const [coverFile, ...pageFiles] = await visible(join(dir, 'pages'));
  const pageSizes = await Promise.all(pageFiles.map((f) => size(join(dir, 'pages', f))));
  // one Page size per Book: every real Book's Pages share one trim
  if (new Set(pageSizes.map(String)).size !== 1)
    throw new Error(`a Book's Pages differ in size (shelfOrder ${published.shelfOrder})`);
  shapes.push({
    previewCount: book.previewCount,
    pages: pageFiles.length,
    cover: await size(join(dir, 'pages', coverFile!)),
    page: pageSizes[0],
    backCover: await size(join(dir, 'back-cover.png')),
    // the Site languages that have the text
    titleTranslation: Object.keys(published.titleTranslation),
    description: Object.keys(published.description),
    ...(book.paperTint && { paperTint: book.paperTint }),
  });
}
await writeFile(out, JSON.stringify(shapes, null, 2) + '\n');
console.log(`wrote ${shapes.length} shapes to ${out.pathname}`);
