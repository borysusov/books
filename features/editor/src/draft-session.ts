// The Draft session: Edit mode's save queue and the Owner's latest texts, with no React ("Edit mode" in docs/plan.md).
import { LOCALES } from '@books/books';
import type { DiscardResult, DoneResult, PublishedTexts, Refused, SaveInput, SaveResult } from './server.ts';

type Locale = (typeof LOCALES)[number];
/** The last save's state; an error is the Server Action's code ("Edit mode" in docs/plan.md, Errors). */
export type Status = 'idle' | 'saving' | 'saved' | Extract<SaveResult, { error: string }>['error'];
/** A piece of Owner text to save: the Draft's ETag is the session's. */
export type Text = Omit<SaveInput, 'etag'>;
/** Which field in which Site language. */
export type Target = Omit<Text, 'value'>;

export type DraftSession = {
  readonly status: Status;
  /** Whether the Draft differs from the published document. */
  readonly differs: boolean;
  /** How many Discards went through: after one, every field starts over with the published text. */
  readonly discards: number;
  /** Queues a save; resolves to whether it reached the Draft. */
  save: (text: Text) => Promise<boolean>;
  publish: () => Promise<void>;
  discard: () => Promise<void>;
  /** "Try again": repeats the last refused save, Publish or Discard. */
  retry: () => void;
  /** The text the Owner last left in a field, or after a Discard the published one; undefined if neither. */
  text: (target: Target) => string | undefined;
  /** Calls `listener` on every change of the above; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void;
};

// the printed Title is one for every Site language
const key = ({ slug, field, locale }: Target) => `${slug ?? ''}/${field}/${field === 'title' ? '' : locale}`;

const refused = (result: unknown): result is Refused => result === 'unauthorized' || result === 'failed';

/** The published text of every field in every Site language, by `key`; '' where it has none. */
function byKey({ books, ...site }: PublishedTexts) {
  const texts = new Map<string, string>();
  const add = (slug: string | undefined, field: Text['field'], values: Partial<Record<Locale, string>> = {}) =>
    LOCALES.forEach((locale) => texts.set(key({ slug, field, locale }), values[locale] ?? ''));
  for (const [field, values] of Object.entries(site)) add(undefined, field as Text['field'], values);
  for (const { slug, title, titleTranslation, description } of books) {
    texts.set(key({ slug, field: 'title', locale: 'en' }), title);
    add(slug, 'titleTranslation', titleTranslation);
    add(slug, 'description', description);
  }
  return texts;
}

/**
 * Saves one at a time, each with the Draft's latest ETag, so an Owner's own saves never conflict with each other;
 * Publish and Discard wait their turn behind them. `etag` is the ETag the Draft was read with, `differs` whether it
 * differs from the published document; `save`, `publish` and `discard` are the app's Server Actions.
 */
export function createDraftSession(options: {
  etag: string | null;
  differs: boolean;
  save: (input: SaveInput) => Promise<SaveResult>;
  publish: () => Promise<DoneResult>;
  discard: () => Promise<DiscardResult>;
}): DraftSession {
  let status: Status = 'idle';
  // Known limit: any saved change counts as a difference, even text typed back to the published one; a reload recounts
  let differs = options.differs;
  let discards = 0;
  /** The Draft's, for the next save. */
  let etag = options.etag;
  let queue: Promise<unknown> = Promise.resolve();
  let lastSave: Promise<boolean> | undefined;
  /** What "Try again" does. */
  let repeatRefused = () => {};
  const texts = new Map<string, string>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());

  const enqueue = <T>(work: () => Promise<T>) => {
    const job = queue.then(work);
    queue = job;
    return job;
  };

  const save = (text: Text): Promise<boolean> => {
    const { value, ...target } = text;
    texts.set(key(target), value);
    status = 'saving';
    const job: Promise<boolean> = enqueue(async () => {
      const result = await options.save({ ...text, etag }).catch((): SaveResult => ({ error: 'failed' }));
      if ('etag' in result) {
        etag = result.etag;
        differs = true;
      } else repeatRefused = () => void save(text);
      // the status of the last save only
      if (lastSave === job) status = 'etag' in result ? 'saved' : result.error;
      changed();
      return 'etag' in result;
    });
    lastSave = job;
    changed();
    return job;
  };

  /** Runs Publish or Discard after the saves before it; a refusal shows as a save's would, and "Try again" repeats it. */
  const runAfterSaves = <T>(server: () => Promise<T | Refused>, done: (result: T) => void): Promise<void> =>
    enqueue(async () => {
      const result = await server().catch(() => 'failed' as const);
      if (refused(result)) {
        repeatRefused = () => void runAfterSaves(server, done);
        status = result;
      } else done(result as T);
      changed();
    });

  return {
    get status() {
      return status;
    },
    get differs() {
      return differs;
    },
    get discards() {
      return discards;
    },
    save,
    publish: () =>
      runAfterSaves(options.publish, () => {
        differs = false;
      }),
    // the published text into every field and the Draft's new ETag
    discard: () =>
      runAfterSaves(options.discard, (result: Exclude<DiscardResult, Refused>) => {
        etag = result.etag;
        texts.clear();
        byKey(result.texts).forEach((value, k) => texts.set(k, value));
        differs = false;
        status = 'idle';
        discards++;
      }),
    retry: () => repeatRefused(),
    text: (target) => texts.get(key(target)),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
