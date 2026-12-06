'use client';

import { NextIntlClientProvider, type Messages } from 'next-intl';
import { usePathname } from 'next/navigation';
import { createContext, Suspense, use, useEffect, useState, type ReactNode } from 'react';
import { routing, type Locale } from './routing';

type Switch = {
  /** The Site language of the route Next rendered (the URL's at the last full page load); internal links keep it. */
  routeLocale: Locale;
  setLocale(locale: Locale): void;
};
const SwitchContext = createContext<Switch | null>(null);

/** The language switch and the route's Site language (LocaleProvider). */
export function useLocaleSwitch(): Switch {
  return use(SwitchContext)!;
}

/** `path` with its Site language prefix replaced by `locale`; a path without one is returned as is. */
export const withLocale = (path: string, locale: Locale) => {
  const [, first = '', ...rest] = path.split('/');
  return (routing.locales as readonly string[]).includes(first) ? ['', locale, ...rest].join('/') : path;
};

/**
 * The Site language, switched in place (#188): a switch swaps the messages and re-renders only the text, and nothing
 * navigates, so no Screen is rebuilt (a `[locale]` navigation remounts every Screen, the Book's canvas with it). The
 * URL, the language cookie and `<html lang>` follow, so a reload or a shared link opens in that language.
 *
 * Next keeps routing under the route's own language: internal links keep `routeLocale`, and the URL of any Screen they
 * (or Back) reach is put back in the chosen language.
 */
export function LocaleProvider({
  initial,
  messages,
  timeZone,
  children,
}: {
  initial: Locale;
  messages: Record<Locale, Messages>;
  timeZone: string;
  children: ReactNode;
}) {
  const [locale, setLocale] = useState(initial);
  const [value] = useState<Switch>(() => ({
    routeLocale: initial,
    setLocale(next) {
      setLocale(next);
      document.documentElement.lang = next;
      // next-intl's own cookie, as its middleware writes it: the next bare `/` opens in this language
      const { name = 'NEXT_LOCALE', maxAge = 31536000 } =
        typeof routing.localeCookie === 'object' ? routing.localeCookie : {};
      document.cookie = `${name}=${next}; path=/; max-age=${maxAge}; samesite=lax`;
    },
  }));
  return (
    <SwitchContext value={value}>
      <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone={timeZone}>
        {children}
        {/* its own Suspense: reading the URL would otherwise make every route dynamic */}
        <Suspense>
          <UrlInLocale locale={locale} />
        </Suspense>
      </NextIntlClientProvider>
    </SwitchContext>
  );
}

/** Keeps the URL in Site language `locale`, after a switch and after any navigation or Back. */
function UrlInLocale({ locale }: { locale: Locale }) {
  const pathname = usePathname();
  useEffect(() => {
    const path = withLocale(location.pathname, locale);
    // the router's own history state, so Back and Forward keep working (as the Switch does)
    if (path !== location.pathname) history.replaceState(history.state, '', path + location.search + location.hash);
  }, [locale, pathname]);
  return null;
}
