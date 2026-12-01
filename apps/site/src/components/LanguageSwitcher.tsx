'use client';

import { useLocale, useTranslations } from 'next-intl';
import { endonyms, switcherLocales } from '../i18n/routing';
import { usePathname, useRouter } from '../i18n/navigation';

/**
 * Changes the Site language and stays on the same Screen: the path, query and hash (the Book and its Page) are kept,
 * and next-intl's router writes the language cookie. Place it anywhere; it does not position itself.
 */
export function LanguageSwitcher() {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations('LanguageSwitcher');
  const locales = switcherLocales(locale);
  if (locales.length < 2) return null;
  return (
    <select
      className="language-switcher"
      aria-label={t('label')}
      value={locale}
      onChange={(e) => {
        // read at change time: a Switch or Turn may have updated the URL with `history.replaceState`
        const { search, hash } = window.location;
        router.replace(pathname + search + hash, { locale: e.target.value as typeof locale });
      }}
    >
      {locales.map((l) => (
        <option key={l} value={l} lang={l}>
          {endonyms[l]}
        </option>
      ))}
    </select>
  );
}
