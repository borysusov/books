import type { Book, Manifest, PageImage } from '@books/books';
import type { ScreenBook } from './BookScreen';

// every web copy: the viewer picks one for the device (docs/plan.md "Textures")
const copies = (img: PageImage) => img.variants.map(({ w, h, webp }) => ({ w, h, url: webp }));

/**
 * `shelf` as the Book screen needs it, with `endNote` (the End card's note, one for every Book), the Owner text in
 * every Site language: the screen shows the Site language's and switches it in place (#188). `edit`: the edit Book screen.
 */
export function screenBooks(shelf: Book[], endNote: Manifest['endNote'] = {}, edit = false): ScreenBook[] {
  // read at build time on the public screen (it is static), so a new address needs a redeploy; unset = no button
  const email = process.env.CONTACT_EMAIL;
  return shelf.map((b) => ({
    slug: b.slug,
    title: b.title,
    language: b.language,
    layout: b.layout,
    texts: { titleTranslation: b.titleTranslation, description: b.description },
    cover: b.cover,
    pages: [b.cover, ...b.pages].map(copies),
    blurs: [b.cover, ...b.pages].map((p) => p.blurDataURL),
    // the Pages' shape: the Cover may be a little larger (#67)
    aspect: (b.pages[0] ?? b.cover).w / (b.pages[0] ?? b.cover).h,
    end: {
      tone: b.tone,
      spine: b.spine,
      notes: endNote,
      contact: email ? { email, title: b.title } : undefined,
      edit,
    },
  }));
}
