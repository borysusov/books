import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getBook, getShelf, getSiteText } from '../../../../books';
import { alternates, type Locale } from '../../../../i18n/routing';
import { notFoundMetadata } from '../../not-found-metadata';
import { BookScreen } from './BookScreen';
import { screenBooks } from './screen-books';
import type { BookParams, ScreenProps } from '../../../screen-props';

// The Book screen, shared by the server build (`page.server.tsx`) and the release build (`page.release.tsx`, #365):
// the two differ only in route segment config that exists under Cache Components alone.

export async function generateStaticParams() {
  const slugs = (await getShelf()).map(({ slug }) => ({ slug }));
  // Cache Components wants at least one; `_` is never a Book's slug, so it prerenders the not-found screen
  return slugs.length ? slugs : [{ slug: '_' }];
}

export async function generateMetadata({ params }: ScreenProps<BookParams>): Promise<Metadata> {
  const { locale, slug } = await params;
  const book = await getBook(slug);
  return book ? { title: book.title, alternates: alternates(locale, `/books/${slug}`) } : notFoundMetadata(locale);
}

/** The Book screen: a fixed layout, the same for every Book, that never scrolls (docs/plan.md "Design"). */
export default async function BookScreenPage({ params }: ScreenProps<BookParams>) {
  const { locale, slug } = await params;
  setRequestLocale(locale as Locale);
  const shelf = await getShelf();
  const start = shelf.findIndex((b) => b.slug === slug);
  if (start < 0) notFound();
  // every Book on the Shelf, so a Switch needs no request
  const books = screenBooks(shelf, (await getSiteText()).endNote);
  return <BookScreen books={books} start={start} />;
}
