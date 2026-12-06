import { defineRouting } from 'next-intl/routing';

/** The four Site languages, in the switcher's order. */
export const siteLocales = ['ru', 'be', 'pl', 'en'] as const;
export type SiteLocale = (typeof siteLocales)[number];

/** Dev-only pseudo-language: English, bracketed and ~50% longer, to catch clipped labels. */
export const pseudoLocale = 'en-XA' as const;
export const pseudoEnabled = process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_PSEUDO_LOCALE === '1';

/**
 * A draft dictionary has not been reviewed yet (be and ru by an Owner, pl by a fluent reader).
 * Its language still routes, but the switcher hides it.
 */
export const draft: Record<SiteLocale, boolean> = { ru: true, be: true, pl: true, en: false };

export const defaultLocale: SiteLocale = 'en';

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
 * Preview builds (dev, e2e) show drafts too, so their dictionaries can be reviewed.
 */
export function switcherLocales(current: Locale, showDrafts = pseudoEnabled): Locale[] {
  const visible: Locale[] = siteLocales.filter((l) => showDrafts || !draft[l] || l === current);
  return visible.includes(current) ? visible : [...visible, current];
}

export const routing = defineRouting({
  locales: pseudoEnabled ? [...siteLocales, pseudoLocale] : [...siteLocales],
  defaultLocale,
  localePrefix: 'always',
  // strictly necessary: remembers the switcher's choice, so no consent banner
  localeCookie: { maxAge: 60 * 60 * 24 * 365 },
  // `hreflang` comes from each Screen's metadata (see `alternates`), so the pseudo-language never leaks into it
  alternateLinks: false,
});

/**
 * First visit: the language cookie wins, else the first exact `Accept-Language` match (by descending q, primary
 * subtag only, so `en-GB` → en), else en. No neighbouring-language mapping (`uk` → en, not ru).
 */
export function negotiate(acceptLanguage: string | null, cookie: string | undefined): SiteLocale {
  if (isSiteLocale(cookie)) return cookie;
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part, i) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { lang: tag.split('-')[0]!.toLowerCase(), q: q ? Number(q.slice(2)) : 1, i };
    })
    .filter((e) => e.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  return (ranked.find((e) => isSiteLocale(e.lang))?.lang as SiteLocale | undefined) ?? defaultLocale;
}

function isSiteLocale(value: string | undefined): value is SiteLocale {
  return (siteLocales as readonly string[]).includes(value ?? '');
}

/** `hreflang` alternates for a Screen; `path` is the part after the locale, e.g. `''` or `/books/x`. */
export function alternates(locale: string, path: string) {
  return {
    canonical: `/${locale}${path}`,
    languages: Object.fromEntries([...siteLocales.map((l) => [l, `/${l}${path}`]), ['x-default', path || '/']]),
  };
}
