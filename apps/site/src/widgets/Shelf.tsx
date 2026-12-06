import type { Book } from '@books/books';
import Link from 'next/link';
import { BookInfo } from '../components/BookInfo';
import { CoverPicture, ForgetPositions, Opening } from '../app/[locale]/books/[slug]/BookViewer';
import type { CSSProperties } from 'react';
import { ShelfList } from './ShelfList';
import { screenBooks } from '../app/[locale]/books/[slug]/screen-books';

/**
 * The Shelf Widget: each of `books` (the Shelf's, in Shelf order) as its Cover and printed Title, linking to its Book screen (`edit`: its edit Book screen),
 * and ⓘ after the Title opening its Book info.
 * Its links keep the route's Site language, `locale`: a language switch changes no route (LocaleProvider).
 */
export function Shelf({ locale, books, edit }: { locale: string; books: Book[]; edit?: boolean }) {
  if (!books.length) return null;
  return (
    <>
      {/* the Pages each Cover Turn shows (#241) */}
      <ForgetPositions
        preload={screenBooks(books).map(({ aspect, layout, pages }) => ({
          aspect,
          spread: layout === 'spread',
          pages: pages.slice(0, 3),
        }))}
      />
      <ShelfList className="shelf">
        {books.map(({ id, slug, title, language, cover, titleTranslation, description }, i) => {
          const href = `/${locale}${edit ? '/edit' : ''}/books/${slug}`;
          return (
            <li key={id} style={{ '--aspect': cover.w / cover.h, '--i': i } as CSSProperties}>
              {/* the printed Title, label included, is in the Book language (ADR-0005); <picture> is the Cover object */}
              <Link prefetch href={href} aria-label={title} lang={language}>
                <Opening slug={slug}>
                  {/* above the fold on the home screen */}
                  <CoverPicture cover={cover} fetchPriority="high" />
                </Opening>
              </Link>
              {/* the Title opens the Book too, but keyboards and screen readers get one stop: the Cover's link; then ⓘ */}
              <div className="shelf-title">
                <Link href={href} prefetch={false} lang={language} tabIndex={-1} aria-hidden>
                  {title}
                </Link>
                <BookInfo
                  book={{ slug, title, language, titleTranslation, description }}
                  edit={edit}
                  className="text-muted-foreground hover:bg-transparent aria-expanded:bg-transparent [&_svg]:size-4"
                />
              </div>
            </li>
          );
        })}
      </ShelfList>
    </>
  );
}
