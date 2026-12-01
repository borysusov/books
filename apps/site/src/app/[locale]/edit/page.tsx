import { getOwner, signOut } from '@books/auth';
import { Button } from '@books/ui';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { routing } from '../../../i18n/routing';

export const metadata: Metadata = { robots: { index: false } };

/** Placeholder Edit mode: who is signed in, and Sign out. The real Edit mode comes after its own grill session. */
export default function EditScreen({ params }: PageProps<'/[locale]/edit'>) {
  return (
    <Suspense>
      <Edit params={params} />
    </Suspense>
  );
}

async function Edit({ params }: Pick<PageProps<'/[locale]/edit'>, 'params'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const owner = await getOwner();
  if (!owner) redirect(`/${locale}/sign-in`);
  const t = await getTranslations({ locale, namespace: 'Edit' });

  async function signOutAction() {
    'use server';
    await signOut(`/${locale}`);
  }

  return (
    <main className="screen message">
      <h1>{t('title')}</h1>
      <p className="secondary">{t('signedInAs', { email: owner })}</p>
      <form action={signOutAction}>
        <Button type="submit" variant="secondary">
          {t('signOut')}
        </Button>
      </form>
    </main>
  );
}
