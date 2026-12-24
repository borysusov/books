import type { Book, Manifest } from '@books/books';
import { pageAspect, viewerCopies } from '../../../../opening/face';
import type { ScreenBook } from './BookScreen';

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
    texts: { titleTranslation: b.titleTranslation, description: b.description },
    cover: b.cover,
    pages: [b.cover, ...b.pages].map(viewerCopies),
    blurs: [b.cover, ...b.pages].map((p) => p.blurDataURL),
    back: b.backCover && {
      copies: viewerCopies(b.backCover),
      blur: b.backCover.blurDataURL,
      aspect: b.backCover.w / b.backCover.h,
      band: b.backSpineWidth ? { width: b.backSpineWidth, side: b.backSpineSide ?? 'right' } : undefined,
    },
    aspect: pageAspect(b),
    end: {
      tone: b.tone,
      spine: b.spine,
      pastedown: b.pastedown && { copies: viewerCopies(b.pastedown), blur: b.pastedown.blurDataURL },
      notes: endNote,
      contact: email ? { email, title: b.title } : undefined,
      edit,
    },
  }));
}
