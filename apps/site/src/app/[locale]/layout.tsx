import { localize } from '@books/books';
import type { Metadata, Viewport } from 'next';
import { hasLocale } from 'next-intl';
import { getTimeZone, getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getSiteText } from '../../books';
import { LocaleProvider } from '../../i18n/LocaleProvider';
import { loadMessages } from '../../i18n/request';
import { ownerLocale, routing, type Locale } from '../../i18n/routing';
import { SITE_URL } from '../../site-url';
import '../globals.css';

export const viewport: Viewport = { viewportFit: 'cover', colorScheme: 'light' };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as (typeof routing.locales)[number], namespace: 'Metadata' });
  // the site title is Owner text (#78)
  const title = localize((await getSiteText()).siteTitle, ownerLocale(locale as Locale))?.text;
  return {
    metadataBase: new URL(SITE_URL),
    title,
    description: t('description'),
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  // every Site language's messages (a few KB): a language switch swaps them in place (LocaleProvider)
  const messages = Object.fromEntries(await Promise.all(routing.locales.map(async (l) => [l, await loadMessages(l)])));
  return (
    <html lang={locale}>
      <body>
        <LocaleProvider initial={locale} messages={messages} timeZone={await getTimeZone()}>
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
