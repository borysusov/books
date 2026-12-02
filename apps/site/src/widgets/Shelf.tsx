import type { Book, PageImage } from '@books/books';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { ForgetEndCards } from '../app/[locale]/books/[slug]/BookViewer';
import type { CSSProperties } from 'react';
import { ShelfList } from './ShelfList';

// the Cover's thumbnails, then the viewer copies for a big Cover on a dense screen
const shelfCopies = (img: PageImage) => [...(img.thumbs ?? []), ...img.variants];
const srcSet = (img: PageImage, format: 'avif' | 'webp') => shelfCopies(img).map((v) => `${v[format]} ${v.w}w`).join(', ');
// the width of `.shelf li` in globals.css: at most 60% of the window tall, ~75% of a phone's width, a third of a wider one
const sizes = (aspect: number) => {
  const tall = `${(60 * aspect).toFixed(2)}vh`;
  return `(max-width: 40rem) min(75vw, ${tall}), min(${tall}, (100vw - 5.5rem) / 3)`;
};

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
            <Link href={`/${locale}${edit ? '/edit' : ''}/books/${slug}`} aria-label={title} lang={language}>
              <picture>
                <source type="image/avif" srcSet={srcSet(cover, 'avif')} sizes={sizes(cover.w / cover.h)} />
                <img
                  src={shelfCopies(cover)[0]!.webp}
                  srcSet={srcSet(cover, 'webp')}
                  sizes={sizes(cover.w / cover.h)}
                  width={cover.w}
                  height={cover.h}
                  alt=""
                  // above the fold on the home screen
                  fetchPriority="high"
                  style={{ backgroundImage: `url(${cover.blurDataURL})` }}
                />
              </picture>
              <span>{title}</span>
            </Link>
          </li>
        ))}
      </ShelfList>
    </>
  );
}
