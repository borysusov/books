import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { alternates } from '../../i18n/routing';
import { Shelf } from '../../widgets/Shelf';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  return { alternates: alternates((await params).locale, '') };
}

/** The home screen. Its Widgets have a fixed placement until Edit mode arranges them. */
export default function HomeScreen({ params }: PageProps<'/[locale]'>) {
  const { locale } = use(params);
  setRequestLocale(locale as Parameters<typeof setRequestLocale>[0]);
  const t = useTranslations('Home');
  return (
    <main className="screen home">
      <div className="corner">
        <LanguageSwitcher />
      </div>
      <h1>{t('title')}</h1>
      <p>{t('intro')}</p>
      <Shelf locale={locale} />
    </main>
  );
}
