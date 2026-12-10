'use client';
import { BOOK_LANGUAGES, LOCALES, localizeElement } from '@books/books';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import {
  createContext,
  use,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ElementType,
  type ReactNode,
} from 'react';
import { createDraftSession, type DraftSession, type Target } from './draft-session.ts';
import type { DiscardResult, DoneResult, SaveInput, SaveResult } from './server.ts';

type Locale = (typeof LOCALES)[number];
/**
 * The Draft session, and `version`, which changes on each of its changes so every reader re-renders: a field that
 * mounts again (a Switch back, the Book info reopened) shows the text the Owner last left in it rather than the text
 * the Screen was rendered with; after a Discard (`session.discards`), every field mounts again with the published text.
 */
type Editing = { session: DraftSession; version: number };
const EditorContext = createContext<Editing | null>(null);

function useEditor() {
  const editor = use(EditorContext);
  if (!editor) throw new Error('EditableText and EditBar go inside <Editor>');
  return editor.session;
}

/**
 * The text the Owner last left in a field, else `initial`; outside Edit mode always `initial`. The caller re-renders
 * on every save, so a Title edited on the Book screen shows in the Book info and the Book dots with no reload.
 */
export function useLatestText() {
  const editor = use(EditorContext);
  return (target: Target, initial: string) => editor?.session.text(target) ?? initial;
}

/**
 * Edit mode on a Screen, around a Draft session (`./draft-session.ts`). `etag` is the ETag the Draft was read with,
 * `differs` whether it differs from the published document; `action`, `publish` and `discard` are the app's Server Actions.
 */
export function Editor(props: {
  etag: string | null;
  differs: boolean;
  action: (input: SaveInput) => Promise<SaveResult>;
  publish: () => Promise<DoneResult>;
  discard: () => Promise<DiscardResult>;
  children: ReactNode;
}) {
  // `changes` counts the session's changes, counted before React's own listener reads it
  const [{ session, changes }] = useState(() => {
    const { etag, differs, action, publish, discard } = props;
    const session = createDraftSession({ etag, differs, save: action, publish, discard });
    const changes = { count: 0 };
    session.subscribe(() => changes.count++);
    return { session, changes };
  });
  const read = () => changes.count;
  const version = useSyncExternalStore(session.subscribe, read, read);
  return <EditorContext value={{ session, version }}>{props.children}</EditorContext>;
}

/**
 * A piece of Owner text, editable where it stands: the element itself becomes `contenteditable="plaintext-only"`,
 * so its font and box stay the same and paste brings in no formatting. Esc or leaving it ends the edit;
 * it saves on leaving and after a second without typing. `texts` is the piece in every Site language; it edits
 * `locale`'s (by default the Site language's) and, while that is empty, shows the fallback faded. Below it, the Site languages with no text
 * (`marker="languages"`), "no translation" when `locale` has none (`"translation"`), or nothing (`"none"`).
 * With `slug` it is that Book's text; `lang` is the element's language when it is not the Site language.
 */
export function EditableText(props: Omit<EditableTextProps, 'locale'> & { locale?: Locale }) {
  const site = useLocale();
  const { discards } = useEditor();
  // the pseudo-language edits the English
  const locale = props.locale ?? ((LOCALES as readonly string[]).includes(site) ? (site as Locale) : 'en');
  // a new field for another Site language or after a Discard: its text, fallback and saved state all start over
  return <Field key={`${locale}/${discards}`} {...props} locale={locale} />;
}

type EditableTextProps = {
  as: ElementType;
  field: Target['field'];
  slug?: string;
  locale: Locale;
  lang?: string;
  texts: Partial<Record<Locale, string>>;
  bookLanguage?: (typeof BOOK_LANGUAGES)[number];
  marker?: 'languages' | 'translation' | 'none';
};

function Field({ as: Tag, field, slug, locale, lang, texts, bookLanguage, marker = 'languages' }: EditableTextProps) {
  const editor = useEditor();
  const target = { field, slug, locale };
  const t = useTranslations('Edit');
  const markerId = useId();
  const [text] = useState(() => editor.text(target) ?? texts[locale] ?? '');
  /** The text in the Draft; null after a failed save, so leaving the field again retries. */
  const saved = useRef<string | null>(text);
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [empty, setEmpty] = useState(!text);

  const fallback = localizeElement(
    Object.fromEntries(Object.entries(texts).filter(([l]) => l !== locale)),
    locale,
    bookLanguage,
  );
  const missing = LOCALES.filter((l) => (l === locale ? empty : !texts[l]));
  const note =
    marker === 'languages' && missing.length
      ? t('missing', { languages: missing.join(' · ') })
      : marker === 'translation' && empty
        ? t('noTranslation')
        : null;

  const commit = (el: HTMLElement) => {
    clearTimeout(idle.current);
    const value = el.innerText.trim();
    if (value === saved.current) return;
    saved.current = value;
    void editor.save({ ...target, value }).then((ok) => {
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
        lang={empty ? fallback?.lang : lang}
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
        onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
          if (e.key !== 'Escape') return;
          // the first Esc only ends the edit; inside the Book info a second one, with no field focused, closes it
          e.stopPropagation();
          e.currentTarget.blur();
        }}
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

/**
 * The strip across the top of every edit Screen. Left: `back` (the Book screen's back control), "Edit mode" and the save
 * status, last, its errors in the Site language; right: "Discard changes" behind one confirm and Publish, both inactive
 * while the Draft equals the published document, then `children` (ⓘ, the language switcher) and the account menu: the
 * Owner's `email`, "View site" (the public version of the current Screen) and "Sign out" (`signOut`, a Server Action).
 * The gap between the two groups takes up a change in the status's width, so no button moves while saving.
 * On a phone the status is a dot and Discard is in the account menu (`.edit-bar` in the app's globals.css).
 */
export function EditBar({
  email,
  signOut,
  back,
  children,
}: {
  email: string;
  signOut: () => Promise<void>;
  back?: ReactNode;
  children?: ReactNode;
}) {
  const { status, retry, differs, publish, discard } = useEditor();
  const t = useTranslations('Edit');
  const locale = useLocale();
  const [confirming, setConfirming] = useState(false);
  // follows the Book screen's Switch too: Next syncs history.replaceState into it
  const publicPath = usePathname().replace(/\/edit(?=\/|$)/, '');
  return (
    <header className="edit-bar">
      <div>
        {back}
        <span className="edit-title">{t('title')}</span>
        <span role="status" className="secondary" data-status={status}>
          <span>
            {status === 'failed'
              ? t.rich('failed', {
                  retry: (label) => (
                    <Button variant="link" onClick={retry}>
                      {label}
                    </Button>
                  ),
                })
              : status === 'unauthorized'
                ? // a new tab, so the typed text stays here; leaving the field after signing in saves it
                  t.rich('unauthorized', {
                    link: (label) => (
                      <a href={`/${locale}/sign-in`} target="_blank">
                        {label}
                      </a>
                    ),
                  })
                : status !== 'idle' && t(status)}
          </span>
        </span>
      </div>
      <div>
        <Button variant="ghost" className="edit-discard" disabled={!differs} onClick={() => setConfirming(true)}>
          {t('discard')}
        </Button>
        <AlertDialog open={confirming} onOpenChange={setConfirming}>
          <AlertDialogContent>
            <AlertDialogTitle>{t('discardConfirm')}</AlertDialogTitle>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  setConfirming(false);
                  void discard();
                }}
              >
                {t('discard')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Button disabled={!differs} onClick={() => void publish()}>
          {t('publish')}
        </Button>
        {children}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" />} aria-label={t('account')}>
            <span aria-hidden className="avatar">
              {email[0]?.toUpperCase()}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{email}</DropdownMenuLabel>
              <DropdownMenuLinkItem closeOnClick render={<a href={publicPath} />}>
                {t('viewSite')}
              </DropdownMenuLinkItem>
              <DropdownMenuItem className="edit-discard-item" disabled={!differs} onClick={() => setConfirming(true)}>
                {t('discard')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void signOut()}>{t('signOut')}</DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
