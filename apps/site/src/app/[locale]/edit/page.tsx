import { getOwner } from '@books/auth';
import { EditableText, EditBar, Editor } from '@books/editor';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getDraft } from '../../../books';
import { ownerLocale, routing } from '../../../i18n/routing';
import { Home } from '../../../widgets/Home';
import { Shelf } from '../../../widgets/Shelf';
import { discardDraft, publishDraft, saveDraftText, signOutOwner } from './actions';

export const metadata: Metadata = { robots: { index: false } };

/** The edit home screen: the home screen rendered from the Draft, its site title, intro and © line editable in place. */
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
  const email = await getOwner();
  if (!email) redirect(`/${locale}/sign-in`);
  const { draft, etag, differs, shelf } = await getDraft();
  const content = ownerLocale(locale);

  return (
    <Editor etag={etag} differs={differs} action={saveDraftText} publish={publishDraft} discard={discardDraft}>
      <EditBar email={email} signOut={signOutOwner.bind(null, locale)} />
      <Home>
        <EditableText as="h1" field="siteTitle" locale={content} texts={draft.siteTitle ?? {}} />
        <EditableText as="p" field="intro" locale={content} texts={draft.intro ?? {}} />
        <Shelf locale={locale} books={shelf} edit />
        <EditableText as="footer" field="copyright" locale={content} texts={draft.copyright ?? {}} />
      </Home>
    </Editor>
  );
}
