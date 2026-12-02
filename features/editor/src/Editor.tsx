'use client';
import { BOOK_LANGUAGES, LOCALES, localizeElement } from '@books/books';
import { Button } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { createContext, use, useId, useRef, useState, type ElementType, type ReactNode } from 'react';
import type { SaveInput, SaveResult } from './server.ts';

type Locale = (typeof LOCALES)[number];
/** The last save's state; an error is the Server Action's code ("Edit mode" in docs/plan.md, Errors). */
type Status = 'idle' | 'saving' | 'saved' | Extract<SaveResult, { error: string }>['error'];
/** Queues a save; resolves to whether it reached the Draft. */
type Save = (field: SaveInput['field'], locale: SaveInput['locale'], value: string) => Promise<boolean>;
const EditorContext = createContext<{ save: Save; status: Status; retry: () => void } | null>(null);

function useEditor() {
  const editor = use(EditorContext);
  if (!editor) throw new Error('EditableText and EditBar go inside <Editor>');
  return editor;
}

/**
 * Edit mode on a Screen: saves one at a time, each with the Draft's latest ETag, so an Owner's own saves never
 * conflict with each other. `etag` is the ETag the Draft was read with; `action` is the app's Server Action.
 */
export function Editor({ etag, action, children }: { etag: string | null; action: (input: SaveInput) => Promise<SaveResult>; children: ReactNode }) {
  const [status, setStatus] = useState<Status>('idle');
  const latest = useRef(etag);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  /** Saves the last refused text again, for "Try again". */
  const failed = useRef(() => {});

  const save: Save = (field, locale, value) => {
    setStatus('saving');
    const job: Promise<boolean> = queue.current.then(async () => {
      const result = await action({ field, locale, value, etag: latest.current }).catch((): SaveResult => ({ error: 'failed' }));
      if ('etag' in result) latest.current = result.etag;
      else failed.current = () => void save(field, locale, value);
      // the status of the last save only
      if (queue.current === job) setStatus('etag' in result ? 'saved' : result.error);
      return 'etag' in result;
    });
    queue.current = job;
    return job;
  };

  return <EditorContext value={{ save, status, retry: () => failed.current() }}>{children}</EditorContext>;
}

/**
 * A piece of Owner text, editable where it stands: the element itself becomes `contenteditable="plaintext-only"`,
 * so its font and box stay the same and paste brings in no formatting. Esc or leaving it ends the edit;
 * it saves on leaving and after a second without typing. `texts` is the piece in every Site language; it edits
 * `locale`'s and, while that is empty, shows the fallback faded. Below it, the Site languages with no text
 * (`marker="languages"`), "no translation" when `locale` has none (`"translation"`), or nothing (`"none"`).
 */
export function EditableText(props: EditableTextProps) {
  // a new field for another Site language: its text, fallback and saved state all start over
  return <Field key={props.locale} {...props} />;
}

type EditableTextProps = {
  as: ElementType;
  field: SaveInput['field'];
  locale: Locale;
  texts: Partial<Record<Locale, string>>;
  bookLanguage?: (typeof BOOK_LANGUAGES)[number];
  marker?: 'languages' | 'translation' | 'none';
};

function Field({
  as: Tag,
  field,
  locale,
  texts,
  bookLanguage,
  marker = 'languages',
}: EditableTextProps) {
  const { save } = useEditor();
  const t = useTranslations('Edit');
  const markerId = useId();
  const text = texts[locale] ?? '';
  /** The text in the Draft; null after a failed save, so leaving the field again retries. */
  const saved = useRef<string | null>(text);
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [empty, setEmpty] = useState(!text);

  const fallback = localizeElement(Object.fromEntries(Object.entries(texts).filter(([l]) => l !== locale)), locale, bookLanguage);
  const missing = LOCALES.filter((l) => (l === locale ? empty : !texts[l]));
  const note =
    marker === 'languages' && missing.length ? t('missing', { languages: missing.join(' · ') })
    : marker === 'translation' && empty ? t('noTranslation')
    : null;

  const commit = (el: HTMLElement) => {
    clearTimeout(idle.current);
    const value = el.innerText.trim();
    if (value === saved.current) return;
    saved.current = value;
    void save(field, locale, value).then((ok) => {
      if (!ok && saved.current === value) saved.current = null;
    });
  };

  // one box for the field and its marker, so a layout sees one item whether or not the marker shows
  return (
    <div className="editable-field">
      <Tag
        className="editable"
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        data-fallback={fallback?.text}
        // while the fallback shows, the element speaks its language
        lang={empty ? fallback?.lang : undefined}
        aria-describedby={note ? markerId : undefined}
        onInput={(e: React.FormEvent<HTMLElement>) => {
          const el = e.currentTarget;
          const isEmpty = !el.innerText.trim();
          // Safari and Firefox can leave a <br> behind, and the faded fallback needs `:empty`
          if (!el.textContent && el.firstChild) el.replaceChildren();
          setEmpty(isEmpty);
          clearTimeout(idle.current);
          idle.current = setTimeout(() => commit(el), 1000);
        }}
        onBlur={(e: React.FocusEvent<HTMLElement>) => commit(e.currentTarget)}
        onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => e.key === 'Escape' && e.currentTarget.blur()}
      >
        {text}
      </Tag>
      {note && (
        <small id={markerId} className="missing secondary">
          {note}
        </small>
      )}
    </div>
  );
}

/** The thin bar on every edit Screen: "Edit mode" and the save status, its errors in the Site language; `children` on the right. */
export function EditBar({ children }: { children?: ReactNode }) {
  const { status, retry } = useEditor();
  const t = useTranslations('Edit');
  const locale = useLocale();
  return (
    <div className="edit-bar">
      <span>{t('title')}</span>
      <span role="status" className="secondary">
        {status === 'failed' ?
          t.rich('failed', {
            retry: (label) => (
              <Button variant="link" onClick={retry}>
                {label}
              </Button>
            ),
          })
        : status === 'unauthorized' ?
          // a new tab, so the typed text stays here; leaving the field after signing in saves it
          t.rich('unauthorized', {
            link: (label) => (
              <a href={`/${locale}/sign-in`} target="_blank">
                {label}
              </a>
            ),
          })
        : status !== 'idle' && t(status)}
      </span>
      {children}
    </div>
  );
}
