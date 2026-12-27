import type { Book, Manifest, PageImage } from '@books/books';
import { pageAspect, viewerCopies } from '../../../../opening/face';
import type { ScreenBook } from './BookScreen';
import type { PageText } from './PageTexts';

/**
 * The Page on the last Sheet's back, beside the End card (#459): the endpaper's left half. A Print PDF has one endpaper
 * for the Book's first Spread and its last, so where the Pastedown is the very picture of the first Spread's right Page,
 * its left Page is the other half. Counted with the Cover, as `pages` here.
 */
const endpaperLeft = (b: Book) =>
  b.pastedown && b.pages[1]?.variants[0]?.webp === b.pastedown.variants[0]?.webp ? 1 : undefined;

const textOf = (p?: PageImage): PageText | undefined => p && { alt: p.alt, words: p.words };

/**
 * `shelf` as the Book screen needs it, with `endNote` (the End card's note, one for every Book), the Owner text in
 * every Site language: the screen shows the Site language's and switches it in place (#188). `edit`: the edit Book screen.
 */
export function screenBooks(shelf: Book[], endNote: Manifest['endNote'] = {}, edit = false): ScreenBook[] {
  // read at build time on the public screen (it is static), so a new address needs a new Release
  const email = process.env.CONTACT_EMAIL;
  // never an End card without it (#503): the live site had none for a day, and nothing failed
  if (!email) throw new Error('Set CONTACT_EMAIL, the contact address on the End card (apps/site/.env.example).');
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
    lastBack: endpaperLeft(b),
    crops: [undefined, ...b.pages.map((p) => p.crops)],
    bars: [undefined, ...b.pages.map((p) => p.bars)],
    sides: [undefined, ...b.pages.map((p) => p.sides)],
    pageTexts: [b.cover, ...b.pages, undefined, b.backCover].map(textOf),
    aspect: pageAspect(b),
    end: {
      tone: b.tone,
      backTone: b.backTone,
      spine: b.spine,
      pastedown: b.pastedown && {
        copies: viewerCopies(b.pastedown),
        blur: b.pastedown.blurDataURL,
        bars: b.pastedown.bars,
        sides: b.pastedown.sides,
      },
      notes: endNote,
      contact: { email, title: b.title },
      edit,
    },
  }));
}
