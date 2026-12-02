import type { Book } from '@books/books';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { CoverPicture, ForgetEndCards, Opening } from '../app/[locale]/books/[slug]/BookViewer';
import type { CSSProperties } from 'react';
import { ShelfList } from './ShelfList';

/** The Shelf Widget: each of `books` (the Shelf's, in Shelf order) as its Cover, linking to its Book screen (`edit`: its edit Book screen). */
export async function Shelf({ locale, books, edit }: { locale: string; books: Book[]; edit?: boolean }) {
  const t = await getTranslations('Home');
  if (!books.length) return null;
  return (
    <>
      <ForgetEndCards />
      <ShelfList className="shelf" aria-label={t('shelf')}>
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
