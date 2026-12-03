// Usage: node scripts/shapes.ts <originals-dir>
// Writes the shapes file, `shapes.json` in this package (#272): per real Book in Shelf order only numbers and flags, so the placeholder Books
// (scripts/placeholders.ts) take the real Books' shapes. No title, slug, text or image from a real Book goes in it.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { bookJsonSchema } from '../src/index.ts';

const [originalsDir] = process.argv.slice(2);
if (!originalsDir) throw new Error('usage: shapes.ts <originals-dir>');
const out = new URL('../shapes.json', import.meta.url);

const visible = async (dir: string) => (await readdir(dir)).filter((f) => !f.startsWith('.')).sort();
const size = async (file: string) => {
  const { width, height } = await sharp(file, { limitInputPixels: false }).metadata();
  return [width, height];
};

const shapes = [];
for (const slug of (await readdir(originalsDir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name)) {
  const book = bookJsonSchema.parse(JSON.parse(await readFile(join(originalsDir, slug, 'book.json'), 'utf8')));
  const [coverFile, ...pageFiles] = await visible(join(originalsDir, slug, 'pages'));
  const pageSizes = await Promise.all(pageFiles.map((f) => size(join(originalsDir, slug, 'pages', f))));
  // one Page size per Book: every real Book's Pages share one trim
  if (new Set(pageSizes.map(String)).size !== 1) throw new Error(`a Book's Pages differ in size (shelfOrder ${book.shelfOrder})`);
  shapes.push({
    order: book.shelfOrder,
    shape: {
    layout: book.layout,
    previewCount: book.previewCount,
    pages: pageFiles.length,
    cover: await size(join(originalsDir, slug, 'pages', coverFile!)),
    page: pageSizes[0],
    noTitleTranslation: Object.keys(book.titleTranslation).length === 0,
    noDescription: Object.keys(book.description).length === 0,
    ...(book.paperTint && { paperTint: book.paperTint }),
    },
  });
}
shapes.sort((a, b) => a.order - b.order);
await writeFile(out, JSON.stringify(shapes.map((s) => s.shape), null, 2) + '\n');
console.log(`wrote ${shapes.length} shapes to ${out.pathname}`);
