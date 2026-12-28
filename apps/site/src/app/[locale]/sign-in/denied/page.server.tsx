import { buttonVariants } from '@books/ui';
import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import Link from 'next/link';
import { use } from 'react';
import type { Locale } from '../../../../i18n/routing';
import type { LocaleParams, ScreenProps } from '../../../screen-props';

export const metadata: Metadata = { robots: { index: false } };

/** Where the callback sends a Google account that is not on the Allow-list. No cookie was set. */
export default function DeniedScreen({ params }: ScreenProps<LocaleParams>) {
  const { locale } = use(params);
  setRequestLocale(locale as Locale);
  const t = useTranslations('SignIn');
  return (
    <main className="screen message">
      <h1>{t('denied')}</h1>
      <Link href={`/${locale}`} className={buttonVariants({ variant: 'link' })}>
        {t('home')}
      </Link>
    </main>
  );
}
