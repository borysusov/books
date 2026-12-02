import { localizeElement, type Book, type LOCALES, type Manifest, type PageImage } from '@books/books';
import { getTranslations } from 'next-intl/server';
import { pseudoLocale, type Locale } from '../../../../i18n/routing';
import type { ScreenBook } from './BookScreen';

// every web copy: the viewer picks one for the device (docs/plan.md "Textures")
const copies = (img: PageImage) => img.variants.map(({ w, h, webp }) => ({ w, h, url: webp }));

/**
 * `shelf` as the Book screen needs it, in Site language `locale`, with `endNote` (the End card's note in every Site
 * language); `edit`: with the text in every Site language, to edit.
 */
export async function screenBooks(shelf: Book[], locale: Locale, endNote: Manifest['endNote'] = {}, edit = false): Promise<ScreenBook[]> {
  // Owner text has no pseudo-language; it reads the English
  const content = (locale === pseudoLocale ? 'en' : locale) as (typeof LOCALES)[number];
  const t = await getTranslations({ locale, namespace: 'Book' });
  // read at build time on the public screen (it is static), so a new address needs a redeploy; unset = no button
  const email = process.env.CONTACT_EMAIL;
  // one note for every Book, in the Site language or the usual fallback; none in any language = no note
  const note = localizeElement(endNote, content);
  return shelf.map((b) => ({
    slug: b.slug,
    title: b.title,
    language: b.language,
    layout: b.layout,
    translated: b.titleTranslation[content],
    description: localizeElement(b.description, content, b.language),
    texts: edit ? { titleTranslation: b.titleTranslation, description: b.description } : undefined,
    cover: b.cover,
    pages: [b.cover, ...b.pages].map(copies),
    blurs: [b.cover, ...b.pages].map((p) => p.blurDataURL),
    // the Pages' shape: the Cover may be a little larger (#67)
    aspect: (b.pages[0] ?? b.cover).w / (b.pages[0] ?? b.cover).h,
    end: {
      tone: b.tone,
      note,
      contactHref: email ? `mailto:${email}?subject=${encodeURIComponent(t('contactSubject', { title: b.title }))}` : undefined,
      edit: edit ? { texts: endNote, locale: content } : undefined,
    },
  }));
}
