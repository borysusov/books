import { buttonVariants } from '@books/ui';
import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { use } from 'react';
import type { Locale } from '../../../../i18n/routing';
import type { LocaleParams, ScreenProps } from '../../../screen-props';

export const metadata: Metadata = { robots: { index: false } };

/** Where the callback sends a sign-in that broke off: expired, refused at Google, or a `state` mismatch. */
export default function FailedScreen({ params }: ScreenProps<LocaleParams>) {
  const { locale } = use(params);
  setRequestLocale(locale as Locale);
  const t = useTranslations('SignIn');
  return (
    <main className="screen message">
      <h1>{t('failed')}</h1>
      {/* a plain link: a next/link would prefetch the sign-in route, and that starts a Google sign-in */}
      <a href={`/${locale}/sign-in`} className={buttonVariants({ variant: 'link' })}>
        {t('retry')}
      </a>
    </main>
  );
}
