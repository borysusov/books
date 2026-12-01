import type { PageImage } from '@books/books';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { getShelf } from '../books';

// the Cover's thumbnails; a store seeded before them has only the viewer copies
const shelfCopies = (img: PageImage) => img.thumbs ?? img.variants;
const srcSet = (img: PageImage, format: 'avif' | 'webp') => shelfCopies(img).map((v) => `${v[format]} ${v.w}w`).join(', ');
const sizes = 'min(36vw, 11rem)'; // matches `.shelf li` in globals.css

/** The Shelf Widget: every published Book's Cover, in Shelf order, linking to its Book screen. */
export async function Shelf({ locale }: { locale: string }) {
  const [books, t] = await Promise.all([getShelf(), getTranslations('Home')]);
  if (!books.length) return null;
  return (
    <ul className="shelf" aria-label={t('shelf')}>
      {books.map(({ id, slug, title, language, cover }) => (
        <li key={id}>
          {/* the printed Title, label included, is in the Book language (ADR-0005) */}
          <Link href={`/${locale}/books/${slug}`} aria-label={title} lang={language}>
            <picture>
              <source type="image/avif" srcSet={srcSet(cover, 'avif')} sizes={sizes} />
              <img
                src={shelfCopies(cover)[0]!.webp}
                srcSet={srcSet(cover, 'webp')}
                sizes={sizes}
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
    </ul>
  );
}
