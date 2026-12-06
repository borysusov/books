import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import en from '../../messages/en.json';
import { pseudoLocale, routing } from './routing';
import { pseudolocalizeAll } from './pseudo';

/** Site language `locale`'s messages. */
export const loadMessages = async (locale: (typeof routing.locales)[number]) =>
  locale === pseudoLocale
    ? pseudolocalizeAll(en)
    : ((await import(`../../messages/${locale}.json`)).default as typeof en);

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  return { locale, messages: await loadMessages(locale) };
});
