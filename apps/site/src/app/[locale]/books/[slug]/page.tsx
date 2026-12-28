import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getBook, getShelf, getSiteText } from '../../../../books';
import { alternates, type Locale } from '../../../../i18n/routing';
import { notFoundMetadata } from '../../not-found-metadata';
import { BookScreen } from './BookScreen';
import { screenBooks } from './screen-books';

/** Every Book has its page built; any other slug is a 404. */
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getShelf()).map(({ slug }) => ({ slug }));
}

type Props = PageProps<'/[locale]/books/[slug]'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const book = await getBook(slug);
  return book ? { title: book.title, alternates: alternates(locale, `/books/${slug}`) } : notFoundMetadata(locale);
}

/** The Book screen: a fixed layout, the same for every Book, that never scrolls (docs/plan.md "Design"). */
export default async function BookScreenPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale as Locale);
  const shelf = await getShelf();
  const start = shelf.findIndex((b) => b.slug === slug);
  if (start < 0) notFound();
  // every Book on the Shelf, so a Switch needs no request
  const books = screenBooks(shelf, (await getSiteText()).endNote);
  return <BookScreen books={books} start={start} />;
}
