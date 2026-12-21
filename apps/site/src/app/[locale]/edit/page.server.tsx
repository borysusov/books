import { getOwner } from '@books/auth';
import { EditableText, EditBar, Editor } from '@books/editor';
import type { Metadata } from 'next';
import { hasLocale } from 'next-intl';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getDraft } from '../../../books';
import { LanguageSwitcher } from '../../../components/LanguageSwitcher';
import { routing } from '../../../i18n/routing';
import { Home } from '../../../widgets/Home';
import { Shelf } from '../../../widgets/Shelf';
import { discardDraft, publishDraft, saveDraftText, signOutOwner } from './actions';
import type { LocaleParams, ScreenProps } from '../../screen-props';

export const metadata: Metadata = { robots: { index: false } };

/** The edit home screen: the home screen rendered from the Draft, its site title, intro, Podcasts link text and © line editable in place. */
export default function EditScreen({ params }: ScreenProps<LocaleParams>) {
  return (
    <Suspense>
      <Edit params={params} />
    </Suspense>
  );
}

async function Edit({ params }: ScreenProps<LocaleParams>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const email = await getOwner();
  if (!email) redirect(`/${locale}/sign-in`);
  const { draft, etag, differs, shelf } = await getDraft();

  return (
    <Editor etag={etag} differs={differs} action={saveDraftText} publish={publishDraft} discard={discardDraft}>
      <Home
        bar={
          <EditBar email={email} signOut={signOutOwner.bind(null, locale)}>
            <LanguageSwitcher />
          </EditBar>
        }
      >
        <EditableText as="h1" field="siteTitle" texts={draft.siteTitle ?? {}} />
        <EditableText as="p" field="intro" texts={draft.intro ?? {}} />
        <Shelf locale={locale} books={shelf} edit />
        {/* the link's text, not a link while it is edited; shown even with no URL yet, so its text can be written */}
        <div className="podcasts">
          <EditableText as="a" field="podcasts" texts={draft.podcasts ?? {}} />
        </div>
        <EditableText as="footer" field="copyright" texts={draft.copyright ?? {}} />
      </Home>
    </Editor>
  );
}
