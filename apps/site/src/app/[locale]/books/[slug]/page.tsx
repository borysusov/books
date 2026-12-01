import { localize, type PageImage } from '@books/books';
import { Button, buttonVariants, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@books/ui';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getBook, getShelf } from '../../../../books';
import { LanguageSwitcher } from '../../../../components/LanguageSwitcher';
import { Link } from '../../../../i18n/navigation';
import { alternates, pseudoLocale, type Locale } from '../../../../i18n/routing';
import { BookViewer } from './BookViewer';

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

// ponytail: one web copy for every screen (≤ 2048 px, the phone texture ceiling); pick per device size when it shows
const src = (img: PageImage) => (img.variants.findLast((v) => Math.max(v.w, v.h) <= 2048) ?? img.variants[0]!).webp;

/** The Book screen: a fixed layout, the same for every Book, that never scrolls (docs/plan.md "Design"). */
export default async function BookScreen({ params }: PageProps<'/[locale]/books/[slug]'>) {
  const { locale, slug } = await params;
  setRequestLocale(locale as Locale);
  const book = await getBook(slug);
  if (!book) notFound();
  const t = await getTranslations('Book');
  // Owner text has no pseudo-language; it reads the English
  const content = locale === pseudoLocale ? 'en' : locale;
  const translated = book.titleTranslation[content as keyof typeof book.titleTranslation];
  const description = localize(book.description, content, book.language);
  // read at build time (the page is static), so a new address needs a redeploy; unset = no button
  const email = process.env.CONTACT_EMAIL;
  const contactHref = email ? `mailto:${email}?subject=${encodeURIComponent(t('contactSubject', { title: book.title }))}` : undefined;

  return (
    <main className="book-screen">
      <header className="book-bar">
        <Link href="/" className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'no-underline' })} aria-label={t('back')}>
          <span aria-hidden className="glyph">‹</span>
        </Link>
        <div>
          {description && (
            <Sheet>
              <SheetTrigger render={<Button variant="ghost" size="icon" aria-label={t('info')} />}>
                <span aria-hidden className="glyph">ⓘ</span>
              </SheetTrigger>
              <SheetContent side="bottom" closeLabel={t('close')}>
                <SheetHeader>
                  <SheetTitle lang={book.language}>{book.title}</SheetTitle>
                  <SheetDescription lang={description.lang === content ? undefined : description.lang}>{description.text}</SheetDescription>
                </SheetHeader>
              </SheetContent>
            </Sheet>
          )}
          <LanguageSwitcher />
        </div>
      </header>
      <div className="book-titles">
        {/* the printed Title stays in the Book language (ADR-0005) */}
        <h1 lang={book.language}>{book.title}</h1>
        {translated && <p>{translated}</p>}
        <p className="secondary">{t('language', { language: book.language })}</p>
      </div>
      <BookViewer slug={book.slug} layout={book.layout} contactHref={contactHref} pages={[book.cover, ...book.pages].map(src)} />
    </main>
  );
}
