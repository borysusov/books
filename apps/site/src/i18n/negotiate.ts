// The first-visit language rule, in one place for `proxy.ts` (the server build) and the release build's `/` (#365),
// which runs it in the browser. No imports: the release script imports this file straight into Node.

/** The four Site languages, in the switcher's order. */
export const siteLocales = ['ru', 'be', 'pl', 'en'] as const;
export type SiteLocale = (typeof siteLocales)[number];

export const defaultLocale: SiteLocale = 'en';

/** next-intl's language cookie: the switcher's choice (LocaleProvider), which beats the browser's languages. */
export const localeCookie = 'NEXT_LOCALE';

/**
 * First visit: the language cookie wins, else the first exact `Accept-Language` match (by descending q, primary
 * subtag only, so `en-GB` → en), else en. No neighbouring-language mapping (`uk` → en, not ru).
 *
 * Self-contained, as `firstVisitScript` sends its source to the browser: it reads nothing outside its parameters.
 */
export function negotiate(
  acceptLanguage: string | null,
  cookie: string | undefined,
  locales: readonly string[] = siteLocales,
  fallback: string = defaultLocale,
): SiteLocale {
  if (cookie && locales.includes(cookie)) return cookie as SiteLocale;
  const ranked = (acceptLanguage ?? '')
    .split(',')
    .map((part, i) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      return { lang: tag.split('-')[0]!.toLowerCase(), q: q ? Number(q.slice(2)) : 1, i };
    })
    .filter((e) => e.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  return (ranked.find((e) => locales.includes(e.lang))?.lang ?? fallback) as SiteLocale;
}

/**
 * The release build's `/` (#365): a script that picks the language by `negotiate`, from the cookie and the browser's
 * languages (in preference order, as `Accept-Language` sends them), and goes there at once, replacing `/` in history.
 */
export function firstVisitScript() {
  const cookie = `(document.cookie.match(/(?:^|; )${localeCookie}=([^;]*)/) || [])[1]`;
  const languages = `(navigator.languages || [navigator.language]).join(',')`;
  const args = [languages, cookie, JSON.stringify(siteLocales), JSON.stringify(defaultLocale)].join(', ');
  return `location.replace('/' + (${negotiate.toString()})(${args}) + location.search + location.hash);`;
}
