import { localize, localizeElement, type PageImage } from '@books/books';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getBook, getShelf, getSiteText } from '../../../../books';
import { alternates, pseudoLocale, type Locale } from '../../../../i18n/routing';
import { BookScreen, type ScreenBook } from './BookScreen';

// fully static: an unknown slug is a real 404, not a 200 shell around the not-found screen
export const ensureStatic = 'navigation';

export async function generateStaticParams() {
  const slugs = (await getShelf()).map(({ slug }) => ({ slug }));
  // Cache Components wants at least one; `_` is never a Book's slug, so it prerenders the not-found screen
  return slugs.length ? slugs : [{ slug: '_' }];
}

export async function generateMetadata({ params }: PageProps<'/[locale]/books/[slug]'>): Promise<Metadata> {
  const { locale, slug } = await params;
  const book = await getBook(slug);
  return book ? { title: book.title, alternates: alternates(locale, `/books/${slug}`) } : {};
}

// every web copy: the viewer picks one for the device (docs/plan.md "Textures")
const copies = (img: PageImage) => img.variants.map(({ w, h, webp }) => ({ w, h, url: webp }));

/** The Book screen: a fixed layout, the same for every Book, that never scrolls (docs/plan.md "Design"). */
export default async function BookScreenPage({ params }: PageProps<'/[locale]/books/[slug]'>) {
  const { locale, slug } = await params;
  setRequestLocale(locale as Locale);
  const shelf = await getShelf();
  const start = shelf.findIndex((b) => b.slug === slug);
  if (start < 0) notFound();
  // Owner text has no pseudo-language; it reads the English
  const content = locale === pseudoLocale ? 'en' : locale;
  const t = await getTranslations('Book');
  // read at build time (the page is static), so a new address needs a redeploy; unset = no button
  const email = process.env.CONTACT_EMAIL;
  // one note for every Book, in the Site language or the usual fallback; none in any language = no note
  const note = localizeElement((await getSiteText()).endNote, content);
  // every Book on the Shelf, so a Switch needs no request
  const books: ScreenBook[] = shelf.map((b) => {
    const description = localize(b.description, content, b.language);
    return {
      slug: b.slug,
      title: b.title,
      language: b.language,
      layout: b.layout,
      translated: b.titleTranslation[content as keyof typeof b.titleTranslation],
      description: description && { text: description.text, lang: description.lang === content ? undefined : description.lang },
      pages: [b.cover, ...b.pages].map(copies),
      blurs: [b.cover, ...b.pages].map((p) => p.blurDataURL),
      // the Pages' shape: the Cover may be a little larger (#67)
      aspect: (b.pages[0] ?? b.cover).w / (b.pages[0] ?? b.cover).h,
      end: {
        tone: b.tone,
        note,
        contactHref: email ? `mailto:${email}?subject=${encodeURIComponent(t('contactSubject', { title: b.title }))}` : undefined,
      },
    };
  });
  return <BookScreen books={books} start={start} />;
}
