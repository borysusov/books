'use client';

import { localizeElement, type PageImage } from '@books/books';
import type { Open } from '@books/page-curl/frame';
import { useLocale } from 'next-intl';
import { Fragment } from 'react';
import { ownerLocale } from '../../../../i18n/routing';
import type { ScreenBook } from './screen-books';

/** What a screen reader reads of a picture: what it shows, in every Site language, and the words printed on it. */
export type PageText = Pick<PageImage, 'alt' | 'words'>;

type Props = {
  /** Each picture's text, by `open`'s numbers; none where there is nothing to read. */
  texts: (PageText | undefined)[];
  open: Open;
  /** The Page beside the End card (`ScreenBook.lastBack`). */
  lastBack: number | undefined;
  /** The Book language: the printed words'. */
  language: ScreenBook['language'];
};

/** The open Pages' texts for a screen reader, the left Page's first (#438): the counter speaks only the position. */
export function PageTexts({ texts, open: { left, right, seeThrough }, lastBack, language }: Props) {
  const locale = ownerLocale(useLocale());
  // a Page seen through its Sheet was read before the Turn
  const beside = seeThrough ? lastBack : left;
  return (
    <div className="page-texts sr-only">
      {[beside, right].map((page, i) => {
        const text = texts[page ?? -1];
        const alt = localizeElement(text?.alt ?? {}, locale, language);
        return (
          <Fragment key={i}>
            {alt && <p lang={alt.lang}>{alt.text}</p>}
            {text?.words && <p lang={language}>{text.words}</p>}
          </Fragment>
        );
      })}
    </div>
  );
}
