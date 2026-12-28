import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Book, Manifest } from '../src/index.ts';
import {
  DRAFT_KEY,
  PUBLISHED_KEY,
  discardDraft,
  folderStorage,
  publishDraft,
  readDraft,
  readDraftForEdit,
  readDraftShelf,
  readPublished,
  setBookText,
  setSiteText,
  type Storage,
} from '../src/node.ts';

const image = {
  id: 'cover',
  hash: 'ab',
  w: 3,
  h: 4,
  variants: [{ w: 3, h: 4, avif: '/books/one/ab-1024.avif', webp: '/books/one/ab-1024.webp' }],
  blurDataURL: 'data:image/webp;base64,AA',
};
const book: Book = {
  id: 'b1',
  slug: 'one',
  status: 'published',
  language: 'ru',
  title: 'Заглушка',
  titleTranslation: { en: 'Placeholder' },
  description: { en: 'A placeholder Book.' },
  cover: image,
  pages: [],
  previewCount: 0,
  shelfOrder: 0,
  updatedAt: '2026-12-01T00:00:00.000Z',
};
const published: Manifest = {
  version: 1,
  siteTitle: { en: 'Placeholder site' },
  intro: { en: 'Placeholder intro', ru: 'Заглушка' },
  books: [book],
};

describe('editing the Draft', () => {
  let dir: string;
  let content: Storage;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'draft-'));
    content = folderStorage(dir);
    await content.put(PUBLISHED_KEY, JSON.stringify(published));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('a missing Draft reads as the published document', async () => {
    expect(await readDraftForEdit(content)).toEqual({ draft: published, etag: null });
  });

  it('setting text writes the Draft only, and the next save needs the new ETag', async () => {
    const { etag } = await readDraftForEdit(content);
    const saved = await setSiteText(
      content,
      { field: 'intro', locale: 'en', value: '  New intro\n\nSecond paragraph\n' },
      etag,
    );
    const { draft, etag: next } = await readDraftForEdit(content);
    expect(saved).toEqual({ etag: next });
    expect(draft.intro).toEqual({ en: 'New intro\n\nSecond paragraph', ru: 'Заглушка' });
    expect(await readPublished(content)).toEqual(published);

    expect(await setSiteText(content, { field: 'siteTitle', locale: 'pl', value: 'Tytuł' }, next)).not.toBe('conflict');
    expect((await readDraftForEdit(content)).draft.siteTitle).toEqual({ en: 'Placeholder site', pl: 'Tytuł' });
  });

  it('clearing the last site title is refused and leaves the Draft unchanged', async () => {
    await expect(setSiteText(content, { field: 'siteTitle', locale: 'en', value: ' ' }, null)).rejects.toThrow(
      /site title/,
    );
    expect(await content.get(DRAFT_KEY)).toBeNull();
  });

  it('a stale ETag returns conflict and leaves the Draft unchanged', async () => {
    const { etag: stale } = await readDraftForEdit(content);
    await setSiteText(content, { field: 'intro', locale: 'en', value: 'Another Owner' }, stale);
    const before = await content.get(DRAFT_KEY);
    expect(await setSiteText(content, { field: 'intro', locale: 'en', value: 'Mine' }, stale)).toBe('conflict');
    expect(await content.get(DRAFT_KEY)).toEqual(before);

    // an ETag from an older Draft, not just "no Draft yet"
    const { etag } = await readDraftForEdit(content);
    await setSiteText(content, { field: 'intro', locale: 'en', value: 'Third' }, etag);
    expect(await setSiteText(content, { field: 'intro', locale: 'en', value: 'Mine' }, etag)).toBe('conflict');
  });

  it('an empty value removes that language', async () => {
    await setSiteText(content, { field: 'intro', locale: 'ru', value: ' \n ' }, null);
    expect((await readDraftForEdit(content)).draft.intro).toEqual({ en: 'Placeholder intro' });
  });

  it('the End card note is set per Site language in the Draft only; clearing its last language leaves none', async () => {
    await setSiteText(content, { field: 'endNote', locale: 'en', value: ' A placeholder note\n' }, null);
    expect((await readDraftForEdit(content)).draft.endNote).toEqual({ en: 'A placeholder note' });
    expect((await readPublished(content)).endNote).toBeUndefined();
    await setSiteText(content, { field: 'endNote', locale: 'en', value: '' }, (await readDraftForEdit(content)).etag);
    expect((await readDraftForEdit(content)).draft.endNote).toEqual({});
  });

  it('Publish makes the published document equal the Draft; "differs" is true only in between', async () => {
    expect((await readDraftShelf(content)).differs).toBe(false);
    await setSiteText(content, { field: 'intro', locale: 'en', value: 'New intro' }, null);
    expect((await readDraftShelf(content)).differs).toBe(true);
    await publishDraft(content);
    expect(await readPublished(content)).toEqual(await readDraft(content));
    expect((await readPublished(content)).intro?.en).toBe('New intro');
    expect((await readDraftShelf(content)).differs).toBe(false);
  });

  it('Discard makes the Draft equal the published document again', async () => {
    const { etag } = await readDraftForEdit(content);
    await setSiteText(content, { field: 'siteTitle', locale: 'en', value: 'Draft title' }, etag);
    const discarded = await discardDraft(content);
    expect(discarded).toEqual({ draft: published, etag: (await readDraftForEdit(content)).etag });
    expect(await readDraft(content)).toEqual(published);
    expect(await readPublished(content)).toEqual(published);
    expect((await readDraftShelf(content)).differs).toBe(false);
  });

  it('the same text set back to the published one does not differ', async () => {
    const { etag } = await readDraftForEdit(content);
    const saved = await setSiteText(content, { field: 'intro', locale: 'en', value: 'Changed' }, etag);
    await setSiteText(
      content,
      { field: 'intro', locale: 'en', value: 'Placeholder intro' },
      saved === 'conflict' ? null : saved.etag,
    );
    expect((await readDraftShelf(content)).differs).toBe(false);
  });

  it("setting a Book's printed Title, Translated title and description writes the Draft only", async () => {
    let { etag } = await readDraftForEdit(content);
    for (const [field, value] of [
      ['title', ' Новая '],
      ['titleTranslation', 'Nowy'],
      ['description', 'Opis\n\nDrugi'],
    ] as const) {
      const saved = await setBookText(content, { slug: 'one', field, locale: 'pl', value }, etag);
      expect(saved).not.toBe('conflict');
      ({ etag } = saved as { etag: string });
    }
    const [edited] = (await readDraftForEdit(content)).draft.books;
    expect(edited).toMatchObject({
      title: 'Новая',
      titleTranslation: { en: 'Placeholder', pl: 'Nowy' },
      description: { en: 'A placeholder Book.', pl: 'Opis\n\nDrugi' },
    });
    expect(await readPublished(content)).toEqual(published);
    // a stale ETag is a conflict, as for the site text
    expect(await setBookText(content, { slug: 'one', field: 'title', locale: 'en', value: 'Mine' }, null)).toBe(
      'conflict',
    );
  });

  it('an empty printed Title or an unknown Book is refused and the Draft is unchanged; an empty translation removes that language', async () => {
    const { etag } = await readDraftForEdit(content);
    await expect(
      setBookText(content, { slug: 'one', field: 'title', locale: 'en', value: ' \n ' }, etag),
    ).rejects.toThrow();
    await expect(
      setBookText(content, { slug: 'none', field: 'description', locale: 'en', value: 'Text' }, etag),
    ).rejects.toThrow();
    expect(await content.get(DRAFT_KEY)).toBeNull();

    await setBookText(content, { slug: 'one', field: 'titleTranslation', locale: 'en', value: '' }, etag);
    expect((await readDraftForEdit(content)).draft.books[0]!.titleTranslation).toEqual({});
  });
});

describe('the Draft for Edit mode', () => {
  let dir: string;
  let content: Storage;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'draft-shelf-'));
    content = folderStorage(dir);
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  // `content` counting the reads of each key
  const counting = (store: Storage) => {
    const reads: Record<string, number> = {};
    const count = (key: string) => void (reads[key] = (reads[key] ?? 0) + 1);
    return {
      reads,
      store: {
        ...store,
        get: (k) => (count(k), store.get(k)),
        getVersioned: (k) => (count(k), store.getVersioned(k)),
      } satisfies Storage,
    };
  };

  it('with no Draft, gives the published Shelf and a null ETag', async () => {
    await content.put(PUBLISHED_KEY, JSON.stringify(published));
    expect(await readDraftShelf(content)).toEqual({ draft: published, etag: null, differs: false, shelf: [book] });
  });

  it('with a Draft, reads each document once for the Shelf, the ETag and whether it differs', async () => {
    await content.put(PUBLISHED_KEY, JSON.stringify(published));
    const [first, second] = [
      { ...book, shelfOrder: 1 },
      { ...book, id: 'b2', slug: 'two', shelfOrder: 0 },
    ];
    const draft = { ...published, books: [first, second] };
    const { etag } = (await content.putIfMatch(DRAFT_KEY, JSON.stringify(draft), null)) as { etag: string };
    const { reads, store } = counting(content);
    expect(await readDraftShelf(store)).toEqual({ draft, etag, differs: true, shelf: [second, first] });
    expect(reads).toEqual({ [DRAFT_KEY]: 1, [PUBLISHED_KEY]: 1 });
  });

  it('leaves a Book with status draft off the Shelf', async () => {
    await content.put(PUBLISHED_KEY, JSON.stringify(published));
    await content.put(
      DRAFT_KEY,
      JSON.stringify({
        ...published,
        books: [book, { ...book, id: 'b2', slug: 'two', status: 'draft', shelfOrder: 1 }],
      }),
    );
    expect((await readDraftShelf(content)).shelf.map((b) => b.slug)).toEqual(['one']);
  });
});
