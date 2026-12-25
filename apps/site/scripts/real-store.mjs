// `node scripts/real-store.mjs <real store> <placeholder store> <out>` (#273): a copy of the real store for e2e, under the
// placeholder Books' slugs and text, so every spec runs unchanged on the real Books' images and shapes. The Book at
// Shelf position N takes placeholder Book N's slug, Title, Translated title, description and Book language; the site's
// own text is the placeholder's too, and so are the Pages' texts for a screen reader (#438). The real Books' images, Page sizes, tone and spine stay, and so does the
// logo. Nothing is printed and nothing is written outside `out`.
import { cpSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [real, placeholder, out] = process.argv.slice(2);
const TEXT = ['slug', 'title', 'titleTranslation', 'description', 'language'];
/** A real picture with the placeholder's texts for a screen reader: a failed test prints what it read. */
const masked = (image, { alt, words } = {}) => ({ ...image, alt, words });

rmSync(out, { recursive: true, force: true });
for (const dir of ['content', 'public']) cpSync(join(real, dir), join(out, dir), { recursive: true });

for (const file of ['draft.json', 'published.json']) {
  const read = (store) => JSON.parse(readFileSync(join(store, 'content', file), 'utf8'));
  const [doc, mask] = [read(out), read(placeholder)];
  const shelf = (d) => [...d.books].sort((a, b) => a.shelfOrder - b.shelfOrder);
  const masks = shelf(mask);
  if (masks.length !== doc.books.length)
    throw new Error(`${file}: ${doc.books.length} real Books, ${masks.length} placeholders`);
  const books = shelf(doc).map((book, i) => {
    const m = masks[i];
    // the image paths name the slug: /books/<slug>/<hash>-<size>.<ext>
    const own = JSON.parse(JSON.stringify(book).replaceAll(`/books/${book.slug}/`, `/books/${m.slug}/`));
    if (file === 'published.json')
      renameSync(join(out, 'public/books', book.slug), join(out, 'public/books', `.${m.slug}`));
    return {
      ...own,
      ...Object.fromEntries(TEXT.map((k) => [k, m[k]])),
      cover: masked(own.cover, m.cover),
      pages: own.pages.map((p, n) => masked(p, m.pages[n])),
      ...(own.backCover && { backCover: masked(own.backCover, m.backCover) }),
      id: m.id,
      shelfOrder: m.shelfOrder,
    };
  });
  // the site's own text (Site title, intro, End note, …): the placeholder's
  writeFileSync(join(out, 'content', file), JSON.stringify({ ...doc, ...mask, logo: doc.logo, books }, null, 2));
}
// renamed through a dot-name first, so a real slug equal to another Book's placeholder slug is never overwritten
for (const m of JSON.parse(readFileSync(join(placeholder, 'content/published.json'), 'utf8')).books)
  renameSync(join(out, 'public/books', `.${m.slug}`), join(out, 'public/books', m.slug));
