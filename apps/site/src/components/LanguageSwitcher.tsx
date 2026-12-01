'use client';

import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuLinkItem, DropdownMenuTrigger } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, type ComponentProps } from 'react';
import { Link, usePathname } from '../i18n/navigation';
import { endonyms, switcherLocales } from '../i18n/routing';

/**
 * Changes the Site language and stays on the same Screen. The `@books/ui` dropdown menu of links: Enter or Space
 * opens it, arrow keys move between languages without navigating, Esc closes it. The links navigate client-side, so
 * in-memory state (the current Page) survives, and next-intl's `Link` writes the language cookie. Place it anywhere;
 * the button does not position itself.
 *
 * A pick unmounts the menu at once, skipping its exit animation: with Cache Components, Next hides the Screen being
 * left with its state, which would freeze the menu mid-fade and play the rest when the Visitor comes back (#66).
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations('LanguageSwitcher');
  const menu = useRef<NonNullable<ComponentProps<typeof DropdownMenu>['actionsRef']>['current']>(null);
  const locales = switcherLocales(locale);
  if (locales.length < 2) return null;
  return (
    <DropdownMenu
      actionsRef={menu}
      onOpenChange={(open, { reason }) => {
        if (!open && reason === 'item-press') menu.current?.unmount();
      }}
    >
      <DropdownMenuTrigger render={<Button variant="ghost" />} aria-label={`${t('label')}: ${endonyms[locale]}`}>
        {endonyms[locale]}
        <span aria-hidden>▾</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {locales.map((l) => (
          <DropdownMenuLinkItem
            key={l}
            closeOnClick
            className="aria-[current=true]:font-semibold"
            render={<Link href={pathname} locale={l} lang={l} hrefLang={l} aria-current={l === locale ? 'true' : undefined} />}
          >
            {endonyms[l]}
          </DropdownMenuLinkItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
