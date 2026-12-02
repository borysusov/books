import { localizeElement } from '@books/books';
import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getShelf, getSiteText } from '../../books';
import { alternates, ownerLocale, type Locale } from '../../i18n/routing';
import { Home } from '../../widgets/Home';
import { Shelf } from '../../widgets/Shelf';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  return { alternates: alternates((await params).locale, '') };
}

/** The home screen. Its Widgets have a fixed placement (docs/plan.md "Edit mode", Layout). */
export default async function HomeScreen({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  const content = ownerLocale(locale as Locale);
  const [{ siteTitle, intro, copyright }, books] = await Promise.all([getSiteText(), getShelf()]);
  const [title, introText, copyrightText] = [siteTitle, intro, copyright].map((t) => localizeElement(t, content));
  return (
    <Home>
      {title && <h1 lang={title.lang}>{title.text}</h1>}
      {introText && <p lang={introText.lang}>{introText.text}</p>}
      <Shelf locale={locale} books={books} />
      {copyrightText && <footer lang={copyrightText.lang}>{copyrightText.text}</footer>}
    </Home>
  );
}
