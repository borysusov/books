'use client';

import { localizeElement, type Book } from '@books/books';
import { EditableText, useLatestText } from '@books/editor';
import { Button, Dialog, DialogContent, DialogTitle, DialogTrigger, InfoIcon } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { ownerLocale } from '../i18n/routing';
import { literata, loadLiterata } from '../literata';
import { useEarlyPress } from './useEarlyPress';

/** A press answered later than this looks like two steps, ms. */
const FONT_MS = 200;

/**
 * ⓘ and the Book info it opens in the middle of the Screen, over a soft dark veil: the printed Title (in the Book language, ADR-0005), the Translated
 * title for the Site language, the Book language, and the description with its fallback, set like a page of a printed
 * book (#389). The box opens once its font is in, or after
 * `FONT_MS` in the system's serif for that opening, so no text changes font in sight and the press is answered at once. `edit`: the description is edited in place; the Titles show the Owner's latest edit. Without a
 * description to show, and outside Edit mode, there is no ⓘ.
 */
export function BookInfo({
  book,
  edit,
  className,
}: {
  book: Pick<Book, 'slug' | 'title' | 'language' | 'titleTranslation' | 'description'>;
  edit?: boolean;
  className?: string;
}) {
  const t = useTranslations('Book');
  const content = ownerLocale(useLocale());
  const latest = useLatestText();
  const [open, setOpen] = useState(false);
  const [fontIn, setFontIn] = useState(false);
  const trigger = useEarlyPress();
  const { slug, language } = book;
  const description = localizeElement(book.description, content, language);
  if (!description && !edit) return null;
  const title = latest({ slug, field: 'title', locale: content }, book.title);
  const translated = latest({ slug, field: 'titleTranslation', locale: content }, book.titleTranslation[content] ?? '');
  const text = [title, translated, t('language', { language }), description?.text].join(' ');
  const change = async (next: boolean) => {
    if (next) setFontIn(await loadLiterata(text, FONT_MS));
    setOpen(next);
  };
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger
        ref={trigger}
        // a head start: before the click, on a touch too
        onPointerEnter={() => loadLiterata(text)}
        render={<Button variant="ghost" size="icon" className={`relative ${className ?? ''}`} />}
      >
        <InfoIcon aria-hidden className="size-6" />
        {/* the name, with the Title so that no two on the Shelf are the same; text, as an `aria-label` has one language */}
        <span className="sr-only">
          {t('info')}, <span lang={language}>{title}</span>
        </span>
      </DialogTrigger>
      <DialogContent closeLabel={t('close')}>
        <div className={`book-info ${fontIn ? literata.className : ''}`}>
          <DialogTitle lang={language} className="text-2xl/[1.2]">
            {title}
          </DialogTitle>
          {translated && <p className="italic">{translated}</p>}
          <p className="secondary text-sm">{t('language', { language })}</p>
          {/* set like a printed page (#297, #389): each line the Owner typed is a paragraph; in Edit mode the text is one field */}
          {edit ? (
            <div className="book-description">
              <EditableText
                key={slug}
                as="p"
                slug={slug}
                field="description"
                locale={content}
                texts={book.description}
                bookLanguage={language}
              />
            </div>
          ) : (
            description && (
              <div className="book-description" lang={description.lang}>
                {description.text
                  .split(/\s*\n\s*/)
                  .filter(Boolean)
                  .map((paragraph, i) => (
                    <p key={i}>{paragraph}</p>
                  ))}
              </div>
            )
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
