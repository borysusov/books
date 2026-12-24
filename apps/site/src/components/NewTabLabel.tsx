'use client';

import { useLocale, useTranslations } from 'next-intl';

/**
 * The text of a link that opens a new tab. The arrow at its end is for the eye only; a screen reader hears the words
 * for it instead, in the Site language, whatever language `text` is in (#436).
 */
export function NewTabLabel({ text }: { text: string }) {
  const t = useTranslations('Link');
  const label = text.replace(/\s*↗\s*$/, '');
  return (
    <>
      {label}
      {label !== text && <span aria-hidden>{text.slice(label.length)}</span>}
      <span className="sr-only" lang={useLocale()}>
        {` (${t('newTab')})`}
      </span>
    </>
  );
}
