'use client';

import { EditableText } from '@books/editor';
import { useLocale, useTranslations } from 'next-intl';
import { ownerLocale } from '../../../../i18n/routing';
import type { ScreenBook } from './screen-books';

/**
 * The Title rows: the printed Title, in the Book language (ADR-0005), the Translated title and the Book language. A Switch
 * announces the new Title. `edit`: the two titles are edited in place, in the Site language.
 */
export function BookTitles({ book, edit }: { book: ScreenBook; edit: boolean }) {
  const t = useTranslations('Book');
  const content = ownerLocale(useLocale());
  const translated = book.texts.titleTranslation[content];
  return (
    <div className="book-titles" aria-live="polite">
      {edit ? (
        <>
          {/* the printed Title is one for every Site language: nothing is missing, nothing falls back */}
          <EditableText
            key={`${book.slug}/title`}
            as="h1"
            lang={book.language}
            slug={book.slug}
            field="title"
            locale={content}
            texts={{ [content]: book.title }}
            marker="none"
          />
          {/* only this Site language's: the public screen shows no other language's translation */}
          <EditableText
            key={`${book.slug}/translated`}
            as="p"
            slug={book.slug}
            field="titleTranslation"
            locale={content}
            texts={{ [content]: translated }}
            marker="translation"
          />
        </>
      ) : (
        <>
          <h1 lang={book.language}>{book.title}</h1>
          {translated && <p>{translated}</p>}
        </>
      )}
      <p className="secondary">{t('language', { language: book.language })}</p>
      {/* the Translated title's row, empty, under the others: the Book's box must not change with the Book a Switch
          goes to, or the Book jumps once the cube, fitted in the box from before the Switch, is gone (#253) */}
      {!edit && !translated && <p aria-hidden>{'\u00a0'}</p>}
    </div>
  );
}
