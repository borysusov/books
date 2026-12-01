import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import en from '../../messages/en.json';
import { pseudoLocale, routing } from './routing';
import { pseudolocalizeAll } from './pseudo';

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const messages = locale === pseudoLocale ? pseudolocalizeAll(en) : (await import(`../../messages/${locale}.json`)).default;
  return { locale, messages };
});
