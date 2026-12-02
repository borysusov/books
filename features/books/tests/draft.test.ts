import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Manifest } from '../src/index.ts';
import { DRAFT_KEY, PUBLISHED_KEY, discardDraft, draftDiffers, folderStorage, publishDraft, readDraft, readDraftForEdit, readPublished, setSiteText, type Storage } from '../src/node.ts';

const published: Manifest = { version: 1, siteTitle: { en: 'Placeholder site' }, intro: { en: 'Placeholder intro', ru: 'Заглушка' }, books: [] };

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
    const saved = await setSiteText(content, { field: 'intro', locale: 'en', value: '  New intro\n\nSecond paragraph\n' }, etag);
    const { draft, etag: next } = await readDraftForEdit(content);
    expect(saved).toEqual({ etag: next });
    expect(draft.intro).toEqual({ en: 'New intro\n\nSecond paragraph', ru: 'Заглушка' });
    expect(await readPublished(content)).toEqual(published);

    expect(await setSiteText(content, { field: 'siteTitle', locale: 'pl', value: 'Tytuł' }, next)).not.toBe('conflict');
    expect((await readDraftForEdit(content)).draft.siteTitle).toEqual({ en: 'Placeholder site', pl: 'Tytuł' });
  });

  it('clearing the last site title is refused and leaves the Draft unchanged', async () => {
    await expect(setSiteText(content, { field: 'siteTitle', locale: 'en', value: ' ' }, null)).rejects.toThrow(/site title/);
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

  it('Publish makes the published document equal the Draft; "differs" is true only in between', async () => {
    expect(await draftDiffers(content)).toBe(false);
    await setSiteText(content, { field: 'intro', locale: 'en', value: 'New intro' }, null);
    expect(await draftDiffers(content)).toBe(true);
    await publishDraft(content);
    expect(await readPublished(content)).toEqual(await readDraft(content));
    expect((await readPublished(content)).intro?.en).toBe('New intro');
    expect(await draftDiffers(content)).toBe(false);
  });

  it('Discard makes the Draft equal the published document again', async () => {
    const { etag } = await readDraftForEdit(content);
    await setSiteText(content, { field: 'siteTitle', locale: 'en', value: 'Draft title' }, etag);
    await discardDraft(content);
    expect(await readDraft(content)).toEqual(published);
    expect(await readPublished(content)).toEqual(published);
    expect(await draftDiffers(content)).toBe(false);
  });

  it('the same text set back to the published one does not differ', async () => {
    const { etag } = await readDraftForEdit(content);
    const saved = await setSiteText(content, { field: 'intro', locale: 'en', value: 'Changed' }, etag);
    await setSiteText(content, { field: 'intro', locale: 'en', value: 'Placeholder intro' }, saved === 'conflict' ? null : saved.etag);
    expect(await draftDiffers(content)).toBe(false);
  });
});
