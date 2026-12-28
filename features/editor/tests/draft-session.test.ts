// Acceptance tests for the Draft session: Edit mode's save queue, with no React, driven by fake save, Publish and
// Discard actions. The interface these tests use:
//   createDraftSession({ etag, differs, save, publish, discard }) → session
//   session.save(text) → Promise<boolean>   (text: SaveInput without `etag`)
//   session.publish() / session.discard() → Promise<void>
//   session.retry()                         ("Try again": repeats the last refused save, Publish or Discard)
//   session.state()                         (a new object on every change)
//     .status                               ('idle' | 'saving' | 'saved' | 'conflict' | 'unauthorized' | 'failed')
//     .differs
//   textIn(state, { field, slug?, locale }) (the text last left in a field, or after a Discard the published one)
import { expect, it } from 'vitest';
import { createDraftSession, textIn } from '../src/draft-session.ts';
import type { DiscardResult, DoneResult, SaveInput, SaveResult } from '../src/server.ts';

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Lets every queued step run. */
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

/** Fake Server Actions: each call is logged, and the test answers it when it wants to. */
function fakeActions() {
  const log: string[] = [];
  const saves: { input: SaveInput; answer: (result: SaveResult) => void }[] = [];
  const publishes: ((result: DoneResult) => void)[] = [];
  const discards: ((result: DiscardResult) => void)[] = [];
  return {
    log,
    saves,
    publishes,
    discards,
    save: (input: SaveInput) => {
      log.push(`save ${input.value} @${input.etag}`);
      const d = deferred<SaveResult>();
      saves.push({ input, answer: d.resolve });
      return d.promise;
    },
    publish: () => {
      log.push('publish');
      const d = deferred<DoneResult>();
      publishes.push(d.resolve);
      return d.promise;
    },
    discard: () => {
      log.push('discard');
      const d = deferred<DiscardResult>();
      discards.push(d.resolve);
      return d.promise;
    },
  };
}

const intro = (value: string) => ({ field: 'intro' as const, locale: 'en' as const, value });

it('saves run one at a time, each with the latest ETag', async () => {
  const fake = fakeActions();
  const session = createDraftSession({ etag: 'e0', differs: false, ...fake });

  const first = session.save(intro('one'));
  const second = session.save(intro('two'));
  const third = session.save(intro('three'));
  await flush();
  // only the first has gone out, with the ETag the Draft was read with
  expect(fake.log).toEqual(['save one @e0']);

  fake.saves[0]!.answer({ etag: 'e1' });
  await flush();
  expect(fake.log).toEqual(['save one @e0', 'save two @e1']);

  fake.saves[1]!.answer({ etag: 'e2' });
  await flush();
  expect(fake.log).toEqual(['save one @e0', 'save two @e1', 'save three @e2']);

  fake.saves[2]!.answer({ etag: 'e3' });
  expect(await Promise.all([first, second, third])).toEqual([true, true, true]);
  expect(session.state().differs).toBe(true);

  // a refused save keeps the latest ETag for the next one
  const refused = session.save(intro('four'));
  await flush();
  fake.saves[3]!.answer({ error: 'conflict' });
  expect(await refused).toBe(false);
  void session.save(intro('five'));
  await flush();
  expect(fake.log.at(-1)).toBe('save five @e3');
});

it('Publish and Discard wait behind earlier saves', async () => {
  const fake = fakeActions();
  const session = createDraftSession({ etag: 'e0', differs: true, ...fake });

  void session.save(intro('one'));
  void session.save(intro('two'));
  const published = session.publish();
  const discarded = session.discard();
  await flush();
  expect(fake.log).toEqual(['save one @e0']);

  fake.saves[0]!.answer({ etag: 'e1' });
  await flush();
  expect(fake.log).toEqual(['save one @e0', 'save two @e1']);

  fake.saves[1]!.answer({ etag: 'e2' });
  await flush();
  expect(fake.log).toEqual(['save one @e0', 'save two @e1', 'publish']);

  fake.publishes[0]!({ ok: true });
  await published;
  expect(session.state().differs).toBe(false);
  await flush();
  expect(fake.log).toEqual(['save one @e0', 'save two @e1', 'publish', 'discard']);

  fake.discards[0]!({ etag: 'e3', texts: { books: [] } });
  await discarded;
});

it('"Try again" repeats the refused save, Publish or Discard', async () => {
  const fake = fakeActions();
  const session = createDraftSession({ etag: 'e0', differs: true, ...fake });

  // a save
  void session.save(intro('one'));
  await flush();
  fake.saves[0]!.answer({ error: 'failed' });
  await flush();
  expect(session.state().status).toBe('failed');
  session.retry();
  await flush();
  expect(fake.log).toEqual(['save one @e0', 'save one @e0']);
  fake.saves[1]!.answer({ etag: 'e1' });
  await flush();
  expect(session.state().status).toBe('saved');

  // Publish
  void session.publish();
  await flush();
  fake.publishes[0]!({ error: 'failed' });
  await flush();
  expect(session.state().status).toBe('failed');
  session.retry();
  await flush();
  expect(fake.log.slice(2)).toEqual(['publish', 'publish']);
  fake.publishes[1]!({ ok: true });
  await flush();
  expect(session.state().differs).toBe(false);

  // Discard
  void session.save(intro('two'));
  await flush();
  fake.saves[2]!.answer({ etag: 'e2' });
  void session.discard();
  await flush();
  fake.discards[0]!({ error: 'unauthorized' });
  await flush();
  expect(session.state().status).toBe('unauthorized');
  session.retry();
  await flush();
  expect(fake.log.slice(4)).toEqual(['save two @e1', 'discard', 'discard']);
  fake.discards[1]!({ etag: 'e3', texts: { books: [] } });
  await flush();
  expect(session.state().status).toBe('idle');
});

it('only the last save’s status shows', async () => {
  const fake = fakeActions();
  const session = createDraftSession({ etag: 'e0', differs: false, ...fake });

  void session.save(intro('one'));
  void session.save(intro('two'));
  expect(session.state().status).toBe('saving');
  await flush();

  // the first save fails, but a later one is still on its way: its result is not shown
  fake.saves[0]!.answer({ error: 'failed' });
  await flush();
  expect(session.state().status).toBe('saving');

  fake.saves[1]!.answer({ etag: 'e1' });
  await flush();
  expect(session.state().status).toBe('saved');

  // and the other way round: an earlier success does not show over the last save's conflict
  void session.save(intro('three'));
  void session.save(intro('four'));
  await flush();
  fake.saves[2]!.answer({ etag: 'e2' });
  await flush();
  expect(session.state().status).toBe('saving');
  fake.saves[3]!.answer({ error: 'conflict' });
  await flush();
  expect(session.state().status).toBe('conflict');
});

it('Discard resets every text to the published one, with the Draft’s new ETag', async () => {
  const fake = fakeActions();
  const session = createDraftSession({ etag: 'e0', differs: false, ...fake });

  const title = (locale: 'en' | 'ru') => ({ field: 'title' as const, slug: 'one', locale });
  void session.save({ ...title('en'), value: 'Typed title' });
  void session.save({ field: 'description', slug: 'one', locale: 'ru', value: 'Typed description' });
  void session.save(intro('Typed intro'));
  await flush();
  fake.saves[0]!.answer({ etag: 'e1' });
  await flush();
  fake.saves[1]!.answer({ etag: 'e2' });
  await flush();
  fake.saves[2]!.answer({ etag: 'e3' });
  await flush();

  // what the Owner left in each field; the printed Title is one for every Site language
  expect(textIn(session.state(), title('en'))).toBe('Typed title');
  expect(textIn(session.state(), title('ru'))).toBe('Typed title');
  expect(textIn(session.state(), { field: 'description', slug: 'one', locale: 'ru' })).toBe('Typed description');
  expect(textIn(session.state(), { field: 'intro', locale: 'en' })).toBe('Typed intro');
  expect(session.state().differs).toBe(true);

  void session.discard();
  await flush();
  fake.discards[0]!({
    etag: 'e9',
    texts: {
      intro: { en: 'Placeholder intro' },
      books: [{ slug: 'one', title: 'Placeholder title', titleTranslation: { en: 'One' }, description: {} }],
    },
  });
  await flush();

  expect(textIn(session.state(), title('en'))).toBe('Placeholder title');
  expect(textIn(session.state(), title('ru'))).toBe('Placeholder title');
  expect(textIn(session.state(), { field: 'intro', locale: 'en' })).toBe('Placeholder intro');
  expect(textIn(session.state(), { field: 'titleTranslation', slug: 'one', locale: 'en' })).toBe('One');
  // a field with no published text in that Site language is empty, not the Owner's old text
  expect(textIn(session.state(), { field: 'description', slug: 'one', locale: 'ru' })).toBe('');
  expect(session.state().differs).toBe(false);
  expect(session.state().status).toBe('idle');

  // the next save goes with the Draft's new ETag
  void session.save(intro('After'));
  await flush();
  expect(fake.log.at(-1)).toBe('save After @e9');
});
