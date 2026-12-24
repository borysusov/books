import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { Locale } from '../../i18n/routing';

/** The tab title of the not-found screen in a Site language (#436). A route that ends in `notFound()` returns it from its `generateMetadata`. */
export async function notFoundMetadata(locale: string): Promise<Metadata> {
  const t = await getTranslations({ locale: locale as Locale, namespace: 'NotFound' });
  return { title: t('title') };
}
