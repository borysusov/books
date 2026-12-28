// The Draft session: Edit mode's save queue and what it knows of the Draft, with no React ("Edit mode" in docs/plan.md).
import { LOCALES, type Locale } from '@books/books';
import type { DiscardResult, DoneResult, PublishedTexts, Refused, SaveInput, SaveResult } from './server.ts';

/** The last save's state; an error is the Server Action's code ("Edit mode" in docs/plan.md, Errors). */
export type Status = 'idle' | 'saving' | 'saved' | Extract<SaveResult, { error: string }>['error'];
/** A piece of Owner text to save: the Draft's ETag is the session's. */
export type Text = Omit<SaveInput, 'etag'>;
/** Which field in which Site language. */
export type Target = Omit<Text, 'value'>;

/** What the Screen shows of the session. Never changed in place: every change is a new one. */
export type DraftState = {
  readonly status: Status;
  /** Whether the Draft differs from the published document. */
  readonly differs: boolean;
  /** How many Discards went through: after one, every field starts over with the published text. */
  readonly discards: number;
  /** The text the Owner last left in each field, or after a Discard the published one, by `key`; see `textIn`. */
  readonly texts: ReadonlyMap<string, string>;
};

export type DraftSession = {
  state: () => DraftState;
  /** Calls `listener` on every change of the state; returns the unsubscribe. */
  subscribe: (listener: () => void) => () => void;
  /** Queues a save; resolves to whether it reached the Draft. */
  save: (text: Text) => Promise<boolean>;
  publish: () => Promise<void>;
  discard: () => Promise<void>;
  /** "Try again": repeats the last refused save, Publish or Discard. */
  retry: () => void;
};

// the printed Title is one for every Site language
const key = ({ slug, field, locale }: Target) => `${slug ?? ''}/${field}/${field === 'title' ? '' : locale}`;

/** The text of a field in `state`; undefined where the Owner left none and nothing was discarded. */
export const textIn = (state: DraftState, target: Target) => state.texts.get(key(target));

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
  // Known limit: any saved change counts as a difference, even text typed back to the published one; a reload recounts
  let state: DraftState = { status: 'idle', differs: options.differs, discards: 0, texts: new Map() };
  /** The Draft's, for the next save. */
  let etag = options.etag;
  let queue: Promise<unknown> = Promise.resolve();
  let lastSave: Promise<boolean> | undefined;
  /** What "Try again" does. */
  let repeatRefused = () => {};
  const listeners = new Set<() => void>();

  const change = (next: Partial<DraftState>) => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  };

  const enqueue = <T>(work: () => Promise<T>) => {
    const job = queue.then(work);
    queue = job;
    return job;
  };

  const save = (text: Text): Promise<boolean> => {
    const { value, ...target } = text;
    const job: Promise<boolean> = enqueue(async () => {
      const result = await options.save({ ...text, etag }).catch((): SaveResult => ({ error: 'failed' }));
      const refused = 'error' in result;
      if (refused) repeatRefused = () => void save(text);
      else etag = result.etag;
      change({
        differs: state.differs || !refused,
        // the status of the last save only
        ...(lastSave === job && { status: refused ? result.error : 'saved' }),
      });
      return !refused;
    });
    lastSave = job;
    change({ status: 'saving', texts: new Map(state.texts).set(key(target), value) });
    return job;
  };

  /** Runs Publish or Discard after the saves before it; a refusal shows as a save's would, and "Try again" repeats it. */
  const runAfterSaves = <T extends object>(action: () => Promise<T | Refused>, done: (result: T) => void) =>
    enqueue(async () => {
      const result = await action().catch((): Refused => ({ error: 'failed' }));
      if ('error' in result) {
        repeatRefused = () => void runAfterSaves(action, done);
        change({ status: result.error });
      } else done(result);
    });

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    save,
    publish: () => runAfterSaves(options.publish, () => change({ differs: false })),
    // the published text into every field and the Draft's new ETag
    discard: () =>
      runAfterSaves(options.discard, (published) => {
        etag = published.etag;
        change({ status: 'idle', differs: false, discards: state.discards + 1, texts: byKey(published.texts) });
      }),
    retry: () => repeatRefused(),
  };
}
