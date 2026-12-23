'use client';

import { localizeElement, type Book } from '@books/books';
import { EditableText, useLatestText } from '@books/editor';
import { Button, Dialog, DialogContent, DialogTitle, DialogTrigger, InfoIcon } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { Literata } from 'next/font/google';
import { useState } from 'react';
import { ownerLocale } from '../i18n/routing';

// the site's one web font, only for the Book info (#389): never preloaded, as the Shelf's first visit and the Opening come first
const literata = Literata({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  style: ['normal', 'italic'],
  axes: ['opsz'],
  preload: false,
  adjustFontFallback: false,
  fallback: ['Georgia', 'serif'],
});

/** Loads the font for `text`: true once it is in, false when it fails or takes over a second. */
const loadFont = (text: string) =>
  Promise.race([
    Promise.all(
      ['16px', 'italic 16px'].map((font) => document.fonts.load(`${font} ${literata.style.fontFamily}`, text)),
    ).then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => setTimeout(resolve, 1000, false)),
  ]);

/**
 * ⓘ and the Book info it opens in the middle of the Screen, over a white veil: the printed Title (in the Book language, ADR-0005), the Translated
 * title for the Site language, the Book language, and the description with its fallback, set like a page of a printed
 * book (#389). The box opens once its font is in, else in the system's serif for that opening, so no text changes font in sight. `edit`: the description is edited in place; the Titles show the Owner's latest edit. Without a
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
  const { slug, language } = book;
  const description = localizeElement(book.description, content, language);
  if (!description && !edit) return null;
  const title = latest({ slug, field: 'title', locale: content }, book.title);
  const translated = latest({ slug, field: 'titleTranslation', locale: content }, book.titleTranslation[content] ?? '');
  const text = [title, translated, t('language', { language }), description?.text].join(' ');
  const change = async (next: boolean) => {
    if (next) setFontIn(await loadFont(text));
    setOpen(next);
  };
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger
        // a head start: before the click, on a touch too
        onPointerEnter={() => loadFont(text)}
        render={<Button variant="ghost" size="icon" aria-label={t('info')} className={className} />}
      >
        <InfoIcon aria-hidden className="size-6" />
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
