'use client';

import { localizeElement } from '@books/books';
import { useLocale } from 'next-intl';
import { useEffect, type ComponentProps } from 'react';
import { ownerLocale } from '../i18n/routing';
import { NewTabLabel } from './NewTabLabel';

/**
 * Owner text in the Site language, with the usual fallback and its own `lang` when it falls back (docs/plan.md
 * "Languages"). It gets every language, so a language switch re-renders it in place (#188). Nothing when no language
 * has it. `documentTitle`: it is also the tab's title (the site title). `logo`: an image shown for the text, which stays
 * its text alternative (#408). A link with `target="_blank"` says that it opens a new tab.
 */
export function OwnerText<T extends 'h1' | 'p' | 'a' | 'footer' | 'span'>({
  as,
  texts,
  documentTitle,
  logo,
  ...props
}: {
  as: T;
  texts: Parameters<typeof localizeElement>[0];
  documentTitle?: boolean;
  logo?: string;
} & ComponentProps<T>) {
  const shown = localizeElement(texts, ownerLocale(useLocale()));
  useEffect(() => {
    if (documentTitle && shown) document.title = shown.text;
  }, [documentTitle, shown?.text]); // eslint-disable-line react-hooks/exhaustive-deps -- only the text matters
  if (!shown) return null;
  const Tag = as as 'p';
  // `sync`: back from a Book, Safari would paint the home screen first and the logo some frames later
  // eslint-disable-next-line @next/next/no-img-element -- a data URL: nothing to load or resize
  const image = logo && <img src={logo} alt={shown.text} decoding="sync" />;
  const newTab = 'target' in props && props.target === '_blank';
  const content = image || (newTab ? <NewTabLabel text={shown.text} /> : shown.text);
  return (
    <Tag {...(props as ComponentProps<'p'>)} lang={shown.lang}>
      {content}
    </Tag>
  );
}
