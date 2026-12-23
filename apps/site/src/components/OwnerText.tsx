'use client';

import { localizeElement } from '@books/books';
import { useLocale } from 'next-intl';
import { useEffect, type ComponentProps } from 'react';
import { ownerLocale } from '../i18n/routing';

/**
 * Owner text in the Site language, with the usual fallback and its own `lang` when it falls back (docs/plan.md
 * "Languages"). It gets every language, so a language switch re-renders it in place (#188). Nothing when no language
 * has it. `documentTitle`: it is also the tab's title (the site title).
 */
export function OwnerText<T extends 'h1' | 'p' | 'a' | 'footer' | 'span'>({
  as,
  texts,
  documentTitle,
  ...props
}: { as: T; texts: Parameters<typeof localizeElement>[0]; documentTitle?: boolean } & ComponentProps<T>) {
  const shown = localizeElement(texts, ownerLocale(useLocale()));
  useEffect(() => {
    if (documentTitle && shown) document.title = shown.text;
  }, [documentTitle, shown?.text]); // eslint-disable-line react-hooks/exhaustive-deps -- only the text matters
  if (!shown) return null;
  const Tag = as as 'p';
  return (
    <Tag {...(props as ComponentProps<'p'>)} lang={shown.lang}>
      {shown.text}
    </Tag>
  );
}
