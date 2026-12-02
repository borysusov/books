import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getBook, getShelf, getSiteText } from '../../../../books';
import { alternates, type Locale } from '../../../../i18n/routing';
import { BookScreen } from './BookScreen';
import { screenBooks } from './screen-books';

// fully static: an unknown slug is a real 404, not a 200 shell around the not-found screen
export const ensureStatic = 'navigation';
// the screen needs its slug (start, not-found), and that is URL data, which instant-navigation validation wants
// under a Suspense. It does not hold a navigation back: the route is fully static and each Shelf link prefetches
// its Book in full (`<Link prefetch>`), so a click waits for no request (measured in #197). Moving the slug behind a
// Suspense made the click 300 ms slower (React's Suspense reveal throttle), so the route opts out of that check.
export const instant = false;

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

/** The Book screen: a fixed layout, the same for every Book, that never scrolls (docs/plan.md "Design"). */
export default async function BookScreenPage({ params }: PageProps<'/[locale]/books/[slug]'>) {
  const { locale, slug } = await params;
  setRequestLocale(locale as Locale);
  const shelf = await getShelf();
  const start = shelf.findIndex((b) => b.slug === slug);
  if (start < 0) notFound();
  // every Book on the Shelf, so a Switch needs no request
  const books = screenBooks(shelf, (await getSiteText()).endNote);
  return <BookScreen books={books} start={start} />;
}
