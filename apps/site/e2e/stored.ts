import { readFileSync } from 'node:fs';

type Size = { w: number; h: number };
type Crop = { from: number; to: number; spareAbove?: number };
type Image = Size & {
  hash: string;
  crops?: Crop[];
  bars?: [string, string][];
  sides?: [string, string];
  alt?: Partial<Record<'ru' | 'be' | 'pl' | 'en', string>>;
  words?: string;
};
type StoredBook = {
  slug: string;
  language: 'ru' | 'be';
  tone: string;
  backTone?: string;
  spine?: { colour: string; width: number };
  cover: Image;
  pages: Image[];
  pastedown?: Image;
  backCover?: Image & { variants: { webp: string; w: number }[] };
};

/** A Book, by its slug or its path, as the web server's store holds it (`E2E_STORE`: the placeholder Books, or on `pnpm e2e:real` the real ones). */
export const stored = (book: string) =>
  (JSON.parse(readFileSync(`${process.env.E2E_STORE}/content/published.json`, 'utf8')).books as StoredBook[]).find(
    (b) => b.slug === book.split('/').at(-1),
  )!;

/** One endpaper lies across the Book's first Spread and its last, whose right half is the Pastedown (#459). */
export const hasEndpaper = (book: string) => {
  const { pages, pastedown } = stored(book);
  return !!pastedown && pastedown.hash === pages[1]?.hash;
};

/** What the Book shows at a time: a Spread, or one Page on a phone. */
type View = 'spread' | 'page';

/**
 * The step of a Book's End card, from its Preview length, so a longer Preview needs no test edit (#364): it comes after
 * the Cover and its Spreads (its Pages on a phone).
 */
export const endStep = (book: string, view: View = 'spread') => {
  const pages = stored(book).pages.length;
  return 1 + (view === 'spread' ? Math.ceil(pages / 2) : pages) + 1;
};

/** How many steps a Book's counter counts: to the End card, and the closed Back cover after it (#425). */
export const steps = (book: string, view?: View) => endStep(book, view) + (stored(book).backCover ? 1 : 0);

/** The counter's text at step `n`, such as "2 / 6". */
export const stepAt = (n: number, book: string, view?: View) => `${n} / ${steps(book, view)}`;
