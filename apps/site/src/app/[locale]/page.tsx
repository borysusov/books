import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { alternates } from '../../i18n/routing';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  return { alternates: alternates((await params).locale, '') };
}

/** Placeholder home screen until the Shelf arrives. */
export default function HomeScreen({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  setRequestLocale(locale as Parameters<typeof setRequestLocale>[0]);
  const t = useTranslations('Home');
  return (
    <main className="screen message">
      <div className="corner">
        <LanguageSwitcher />
      </div>
      <h1>{t('title')}</h1>
      <p>{t('intro')}</p>
      <p className="secondary">{t('books', { count: 3 })}</p>
    </main>
  );
}
