import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { bookJsonSchema, manifestSchema } from '../src/index.ts';

// #289: every Book is a Spread, so a Book has no `layout` field at all.
const store = new URL('../placeholder-store/content/', import.meta.url);

describe('no Book-level layout field (#289)', () => {
  it('the placeholder store has none, and still passes the schema', async () => {
    for (const file of ['published.json', 'draft.json']) {
      const doc = JSON.parse(await readFile(new URL(file, store), 'utf8')) as { books: Record<string, unknown>[] };
      expect(doc.books.length).toBeGreaterThan(0);
      for (const b of doc.books) expect(b).not.toHaveProperty('layout');
    }
    const published = JSON.parse(await readFile(new URL('published.json', store), 'utf8'));
    expect(manifestSchema.safeParse(published).success).toBe(true);
  });

  it('the schema rejects a Book that carries one', () => {
    const book = {
      id: 'b1',
      slug: 'book-1',
      language: 'ru',
      title: 'Placeholder',
      titleTranslation: {},
      description: {},
      previewCount: 1,
      shelfOrder: 0,
      status: 'published',
    };
    expect(bookJsonSchema.safeParse(book).success).toBe(true);
    expect(bookJsonSchema.safeParse({ ...book, layout: 'spread' }).success).toBe(false);
  });

  it('a Preview of n Spreads is 2 × n Pages', async () => {
    const { previewPageLimit } = await import('../src/index.ts');
    expect(previewPageLimit({ previewCount: 2 })).toBe(4);
  });
});
