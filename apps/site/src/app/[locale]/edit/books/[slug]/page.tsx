import { getOwner } from '@books/auth';
import { onShelf } from '@books/books/node';
import { EditBar, Editor, type SaveInput } from '@books/editor';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getDraft } from '../../../../../books';
import { pseudoLocale, routing } from '../../../../../i18n/routing';
import { BookScreen } from '../../../books/[slug]/BookScreen';
import { screenBooks } from '../../../books/[slug]/screen-books';
import { discardDraft, publishDraft, saveDraftText, signOutOwner } from '../../actions';

export const metadata: Metadata = { robots: { index: false } };

/** The edit Book screen: the Book screen rendered from the Draft, its Titles and description editable in place. */
export default function EditBookScreen({ params }: PageProps<'/[locale]/edit/books/[slug]'>) {
  return (
    <Suspense>
      <EditBook params={params} />
    </Suspense>
  );
}

async function EditBook({ params }: Pick<PageProps<'/[locale]/edit/books/[slug]'>, 'params'>) {
  const { locale, slug } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const email = await getOwner();
  if (!email) redirect(`/${locale}/sign-in`);
  const { draft, etag, differs } = await getDraft();
  const shelf = onShelf(draft);
  const start = shelf.findIndex((b) => b.slug === slug);
  if (start < 0) notFound();
  // Owner text has no pseudo-language: it edits the English
  const content: SaveInput['locale'] = locale === pseudoLocale ? 'en' : locale;

  return (
    <Editor etag={etag} differs={differs} action={saveDraftText} publish={publishDraft} discard={discardDraft}>
      <BookScreen books={await screenBooks(shelf, locale, draft.endNote, true)} start={start} edit={{ bar: <EditBar email={email} signOut={signOutOwner.bind(null, locale)} />, locale: content }} />
    </Editor>
  );
}
