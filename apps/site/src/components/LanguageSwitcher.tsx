'use client';

import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuLinkItem, DropdownMenuTrigger } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useRef, type ComponentProps } from 'react';
import { useLocaleSwitch, withLocale } from '../i18n/LocaleProvider';
import { endonyms, switcherLocales } from '../i18n/routing';
import { useEarlyPress } from './useEarlyPress';

/**
 * Changes the Site language and stays on the same Screen. The `@books/ui` dropdown menu of links: Enter or Space
 * opens it, arrow keys move between languages without navigating, Esc closes it. A pick switches in place
 * (LocaleProvider): nothing navigates, so the Screen, the Book and its Page stay as they are; the links' `href` is
 * the same Screen in that language, for a new tab. Place it anywhere; the button does not position itself.
 *
 * A pick unmounts the menu at once, skipping its exit animation: the Screen shows the new language at once (#66).
 */
export function LanguageSwitcher() {
  const trigger = useEarlyPress();
  const locale = useLocale();
  const pathname = usePathname();
  const { routeLocale, setLocale } = useLocaleSwitch();
  const t = useTranslations('LanguageSwitcher');
  const menu = useRef<NonNullable<ComponentProps<typeof DropdownMenu>['actionsRef']>['current']>(null);
  const locales = switcherLocales(locale, undefined, routeLocale);
  if (locales.length < 2) return null;
  const code = locale.split('-')[0]!.toUpperCase();
  return (
    <DropdownMenu
      actionsRef={menu}
      onOpenChange={(open, { reason }) => {
        if (!open && reason === 'item-press') menu.current?.unmount();
      }}
    >
      <DropdownMenuTrigger
        ref={trigger}
        render={<Button variant="ghost" />}
        aria-label={`${t('label')}: ${endonyms[locale]} (${code})`} // both texts it may show (#454)
      >
        {/* the edit strip on a phone shows the short code instead (globals.css), so it stays one row */}
        <span className="language-name">{endonyms[locale]}</span>
        <span className="language-code">{code}</span>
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
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // a new tab or window: the link's own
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
