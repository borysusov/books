import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getShelf, getSiteText } from '../../books';
import { contactEmail } from '../../contact';
import { OwnerText } from '../../components/OwnerText';
import { alternates, type Locale } from '../../i18n/routing';
import { CopyrightLine } from '../../widgets/CopyrightLine';
import { Home } from '../../widgets/Home';
import { Shelf } from '../../widgets/Shelf';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  return { alternates: alternates((await params).locale, '') };
}

/** The home screen. Its Widgets have a fixed placement (docs/plan.md "Edit mode", Layout). */
export default async function HomeScreen({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const [{ siteTitle, intro, copyright, podcasts, podcastsUrl, instagramUrl, logo }, books] = await Promise.all([
    getSiteText(),
    getShelf(),
  ]);
  // Owner text in every language: the client shows the Site language's, and switches it in place (OwnerText)
  return (
    <Home>
      <OwnerText as="h1" texts={siteTitle} logo={logo} documentTitle />
      <OwnerText as="p" texts={intro} />
      <Shelf locale={locale} books={books} />
      {podcastsUrl && Object.values(podcasts).some(Boolean) && (
        <div className="podcasts">
          <OwnerText as="a" texts={podcasts} href={podcastsUrl} target="_blank" rel="noopener" />
        </div>
      )}
      <CopyrightLine texts={copyright} instagramUrl={instagramUrl} email={contactEmail()} />
    </Home>
  );
}
