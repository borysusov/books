import { defineRouting } from 'next-intl/routing';
import { defaultLocale, localeCookie, siteLocales, type SiteLocale } from './negotiate';

export { defaultLocale, negotiate, siteLocales, type SiteLocale } from './negotiate';

/** Dev-only pseudo-language: English, bracketed and ~50% longer, to catch clipped labels. */
export const pseudoLocale = 'en-XA' as const;
export const pseudoEnabled = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_PSEUDO_LOCALE === '1';

/**
 * A draft dictionary has not been reviewed yet (be and ru by an Owner, pl by a fluent reader).
 * Its language still routes, but the switcher hides it.
 */
export const draft: Record<SiteLocale, boolean> = { ru: true, be: true, pl: true, en: false };

export type Locale = SiteLocale | typeof pseudoLocale;

/** The language of the Owner text shown in a Site language: Owner text has no pseudo-language, so it reads the English. */
export const ownerLocale = (locale: Locale): SiteLocale => (locale === pseudoLocale ? 'en' : locale);

/** The switcher's labels: each language in its own name, no flags. */
export const endonyms: Record<Locale, string> = {
  ru: 'Русский',
  be: 'Беларуская',
  pl: 'Polski',
  en: 'English',
  [pseudoLocale]: '[Énglísh]',
};

/**
 * Languages the switcher offers: the non-draft ones plus the current one, so it always shows where the visitor is.
 * `route`, the language the page was opened in, stays too: a switch away from a draft could otherwise leave one language,
 * and the switcher would vanish under the Visitor's focus (#436).
 * Preview builds (dev, e2e) show drafts too, so their dictionaries can be reviewed.
 */
export function switcherLocales({
  current,
  route = current,
  showDrafts = pseudoEnabled,
}: {
  current: Locale;
  route?: Locale;
  showDrafts?: boolean;
}): Locale[] {
  const visible: Locale[] = siteLocales.filter((l) => showDrafts || !draft[l] || l === current || l === route);
  return visible.includes(current) ? visible : [...visible, current];
}

export const routing = defineRouting({
  locales: pseudoEnabled ? [...siteLocales, pseudoLocale] : [...siteLocales],
  defaultLocale,
  localePrefix: 'always',
  // strictly necessary: remembers the switcher's choice, so no consent banner
  localeCookie: { name: localeCookie, maxAge: 60 * 60 * 24 * 365 },
  // `hreflang` comes from each Screen's metadata (see `alternates`), so the pseudo-language never leaks into it
  alternateLinks: false,
});

/** `hreflang` alternates for a Screen; `path` is the part after the locale, e.g. `''` or `/books/x`. */
export function alternates(locale: string, path: string) {
  return {
    canonical: `/${locale}${path}`,
    languages: Object.fromEntries([...siteLocales.map((l) => [l, `/${l}${path}`]), ['x-default', path || '/']]),
  };
}
