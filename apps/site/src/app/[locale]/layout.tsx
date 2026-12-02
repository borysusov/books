import { localize } from '@books/books';
import type { Metadata, Viewport } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getSiteText } from '../../books';
import { pseudoLocale, routing } from '../../i18n/routing';
import '../globals.css';

export const viewport: Viewport = { viewportFit: 'cover', colorScheme: 'light' };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale: locale as (typeof routing.locales)[number], namespace: 'Metadata' });
  // the site title is Owner text (#78), with no pseudo-language: it reads the English
  const title = localize((await getSiteText()).siteTitle, locale === pseudoLocale ? 'en' : locale)?.text;
  return {
    metadataBase: new URL(process.env.SITE_URL ?? 'http://localhost:3000'),
    title,
    description: t('description'),
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
