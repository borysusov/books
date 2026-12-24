import { readFileSync } from 'node:fs';

type Size = { w: number; h: number };
type StoredBook = { slug: string; tone: string; spine?: { colour: string; width: number }; cover: Size; pages: Size[] };

/** A Book, by its slug or its path, as the web server's store holds it (`E2E_STORE`: the placeholder Books, or on `pnpm e2e:real` the real ones). */
export const stored = (book: string) =>
  (JSON.parse(readFileSync(`${process.env.E2E_STORE}/content/published.json`, 'utf8')).books as StoredBook[]).find(
    (b) => b.slug === book.split('/').at(-1),
  )!;

/** What the Book shows at a time: a Spread, or one Page on a phone. */
type View = 'spread' | 'page';

/**
 * How many steps a Book's counter counts, from its Preview length, so a longer Preview needs no test edit (#364): the
 * Cover, its Spreads (its Pages on a phone) and the End card.
 */
export const steps = (book: string, view: View = 'spread') => {
  const pages = stored(book).pages.length;
  return 1 + (view === 'spread' ? Math.ceil(pages / 2) : pages) + 1;
};

/** The counter's text at step `n`, such as "2 / 6". */
export const stepAt = (n: number, book: string, view?: View) => `${n} / ${steps(book, view)}`;
