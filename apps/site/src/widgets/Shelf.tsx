import type { Book } from '@books/books';
import Link from 'next/link';
import { CoverPicture, ForgetPositions, Opening } from '../app/[locale]/books/[slug]/BookViewer';
import type { CSSProperties } from 'react';
import { ShelfList } from './ShelfList';
import { screenBooks } from '../app/[locale]/books/[slug]/screen-books';

/**
 * The Shelf Widget: each of `books` (the Shelf's, in Shelf order) as its Cover, linking to its Book screen (`edit`: its edit Book screen).
 * Its links keep the route's Site language, `locale`: a language switch changes no route (LocaleProvider).
 */
export function Shelf({ locale, books, edit }: { locale: string; books: Book[]; edit?: boolean }) {
  if (!books.length) return null;
  return (
    <>
      {/* the Pages each Cover Turn shows (#241) */}
      <ForgetPositions preload={screenBooks(books).map(({ aspect, layout, pages }) => ({ aspect, spread: layout === 'spread', pages: pages.slice(0, 3) }))} />
      <ShelfList className="shelf">
        {books.map(({ id, slug, title, language, cover }, i) => (
          <li key={id} style={{ '--aspect': cover.w / cover.h, '--i': i } as CSSProperties}>
            {/* the printed Title, label included, is in the Book language (ADR-0005); <picture> is the Cover object */}
            <Link prefetch href={`/${locale}${edit ? '/edit' : ''}/books/${slug}`} aria-label={title} lang={language}>
              <Opening slug={slug}>
                {/* above the fold on the home screen */}
                <CoverPicture cover={cover} fetchPriority="high" />
              </Opening>
              <span>{title}</span>
            </Link>
          </li>
        ))}
      </ShelfList>
    </>
  );
}
