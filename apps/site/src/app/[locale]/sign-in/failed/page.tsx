import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import Link from 'next/link';
import { use } from 'react';

export const metadata: Metadata = { robots: { index: false } };

/** Where the callback sends a sign-in that broke off: expired, refused at Google, or a `state` mismatch. */
export default function FailedScreen({ params }: PageProps<'/[locale]/sign-in/failed'>) {
  const { locale } = use(params);
  setRequestLocale(locale as Parameters<typeof setRequestLocale>[0]);
  const t = useTranslations('SignIn');
  return (
    <main className="screen message">
      <h1>{t('failed')}</h1>
      <Link href={`/${locale}/sign-in`}>{t('retry')}</Link>
    </main>
  );
}
