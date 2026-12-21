import { getOwner } from '@books/auth';
import { Editor } from '@books/editor';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getDraft } from '../../../../../books';
import { routing } from '../../../../../i18n/routing';
import { BookScreen } from '../../../books/[slug]/BookScreen';
import { screenBooks } from '../../../books/[slug]/screen-books';
import { discardDraft, publishDraft, saveDraftText, signOutOwner } from '../../actions';
import type { ScreenProps } from '../../../../screen-props';

export const metadata: Metadata = { robots: { index: false } };

/** The edit Book screen: the Book screen rendered from the Draft, its Titles and description editable in place. */
export default function EditBookScreen({ params }: ScreenProps<{ locale: string; slug: string }>) {
  return (
    <Suspense>
      <EditBook params={params} />
    </Suspense>
  );
}

async function EditBook({ params }: ScreenProps<{ locale: string; slug: string }>) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const email = await getOwner();
  if (!email) redirect(`/${locale}/sign-in`);
  const { draft, etag, differs, shelf } = await getDraft();
  const start = shelf.findIndex((b) => b.slug === slug);
  if (start < 0) notFound();

  return (
    <Editor etag={etag} differs={differs} action={saveDraftText} publish={publishDraft} discard={discardDraft}>
      <BookScreen
        books={screenBooks(shelf, draft.endNote, true)}
        start={start}
        edit={{ email, signOut: signOutOwner.bind(null, locale) }}
      />
    </Editor>
  );
}
