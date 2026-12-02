import { getOwner, signOut } from '@books/auth';
import { onShelf } from '@books/books/node';
import { EditableText, EditBar, Editor } from '@books/editor';
import { Button } from '@books/ui';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getDraft } from '../../../books';
import { pseudoLocale, routing } from '../../../i18n/routing';
import { Home } from '../../../widgets/Home';
import { Shelf } from '../../../widgets/Shelf';
import { saveDraftText } from './actions';

export const metadata: Metadata = { robots: { index: false } };

/** The edit home screen: the home screen rendered from the Draft, its site title and intro editable in place. */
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
  if (!(await getOwner())) redirect(`/${locale}/sign-in`);
  const [{ draft, etag }, t] = await Promise.all([getDraft(), getTranslations({ locale, namespace: 'Edit' })]);
  // Owner text has no pseudo-language: it edits the English
  const content = locale === pseudoLocale ? 'en' : locale;

  async function signOutAction() {
    'use server';
    await signOut(`/${locale}`);
  }

  return (
    <Editor etag={etag} action={saveDraftText}>
      <EditBar labels={{ title: t('title'), saving: t('saving'), saved: t('saved'), error: t('error') }}>
        {/* until the account menu (#83) */}
        <form action={signOutAction}>
          <Button type="submit" variant="ghost">
            {t('signOut')}
          </Button>
        </form>
      </EditBar>
      <Home>
        <EditableText as="h1" field="siteTitle" locale={content} text={draft.siteTitle?.[content] ?? ''} />
        <EditableText as="p" field="intro" locale={content} text={draft.intro?.[content] ?? ''} />
        <Shelf locale={locale} books={onShelf(draft)} />
      </Home>
    </Editor>
  );
}
