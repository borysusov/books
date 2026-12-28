'use client';

import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuLinkItem, DropdownMenuTrigger } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useLocaleSwitch, withLocale } from '../i18n/LocaleProvider';
import { endonyms, switcherLocales } from '../i18n/routing';
import { isPlainClick } from '../plain-click';

/**
 * Changes the Site language and stays on the same Screen. The `@books/ui` dropdown menu of links: Enter or Space
 * opens it, arrow keys move between languages without navigating, Esc closes it. A pick switches in place
 * (LocaleProvider): nothing navigates, so the Screen, the Book and its Page stay as they are; the links' `href` is
 * the same Screen in that language, for a new tab. Place it anywhere; the button does not position itself.
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const { routeLocale, setLocale } = useLocaleSwitch();
  const t = useTranslations('LanguageSwitcher');
  const locales = switcherLocales({ current: locale, route: routeLocale });
  if (locales.length < 2) return null;
  const code = locale.split('-')[0]!.toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" className="small-window:px-3" />}
        aria-label={`${t('label')}: ${endonyms[locale]}, ${code}`} // both texts it may show (#454)
      >
        <span className="small-window:hidden">{endonyms[locale]}</span>
        <span className="hidden small-window:inline">{code}</span>
        <span aria-hidden>▾</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {locales.map((l) => (
          <DropdownMenuLinkItem
            key={l}
            closeOnClick
            className="aria-[current=true]:font-semibold"
            render={
              <a
                href={withLocale(pathname, l)}
                lang={l}
                hrefLang={l}
                aria-current={l === locale ? 'true' : undefined}
                onClick={(e) => {
                  if (!isPlainClick(e)) return;
                  e.preventDefault();
                  setLocale(l);
                }}
              />
            }
          >
            {endonyms[l]}
          </DropdownMenuLinkItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
