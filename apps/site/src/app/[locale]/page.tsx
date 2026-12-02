import { localizeElement } from '@books/books';
import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { getSiteText } from '../../books';
import { LanguageSwitcher } from '../../components/LanguageSwitcher';
import { alternates, pseudoLocale, type Locale } from '../../i18n/routing';
import { Shelf } from '../../widgets/Shelf';

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  return { alternates: alternates((await params).locale, '') };
}

/** The home screen. Its Widgets have a fixed placement (docs/plan.md "Edit mode", Layout). */
export default async function HomeScreen({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);
  // Owner text has no pseudo-language; it reads the English
  const content = locale === pseudoLocale ? 'en' : locale;
  const { siteTitle, intro } = await getSiteText();
  const [title, introText] = [localizeElement(siteTitle, content), localizeElement(intro, content)];
  return (
    <main className="screen home">
      <div className="corner">
        <LanguageSwitcher />
      </div>
      {title && <h1 lang={title.lang}>{title.text}</h1>}
      {introText && <p lang={introText.lang}>{introText.text}</p>}
      <Shelf locale={locale} />
    </main>
  );
}
