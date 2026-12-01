'use client';
/* eslint-disable boundaries/ui-from-books-ui -- hand-built until #23 moves it onto @books/ui */

import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import { Link, usePathname } from '../i18n/navigation';
import { endonyms, switcherLocales } from '../i18n/routing';

/**
 * Changes the Site language and stays on the same Screen. A native popover of links: Esc and outside clicks close it,
 * and arrow keys never navigate. The links navigate client-side, so in-memory state (the current Page) survives, and
 * next-intl's `Link` writes the language cookie. Place it anywhere; the button does not position itself.
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations('LanguageSwitcher');
  const menu = useId();
  const locales = switcherLocales(locale);
  if (locales.length < 2) return null;
  return (
    <>
      <button className="language-switcher" popoverTarget={menu} aria-label={`${t('label')}: ${endonyms[locale]}`}>
        {endonyms[locale]}
      </button>
      <ul id={menu} popover="auto" className="language-menu">
        {locales.map((l) => (
          <li key={l}>
            <Link
              href={pathname}
              locale={l}
              lang={l}
              hrefLang={l}
              aria-current={l === locale ? 'true' : undefined}
              onClick={() => document.getElementById(menu)?.hidePopover()}
            >
              {endonyms[l]}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
