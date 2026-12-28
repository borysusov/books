import type { Book, Crop, Manifest, PageImage } from '@books/books';
import type { ImageVariant } from '@books/page-curl/pick';
import type { BackBand } from '@books/page-curl/react';
import { pageAspect, viewerCopies } from '../../../../opening/face';
import type { End } from './EndCard';
import type { PageText } from './PageTexts';

/** What the Book screen needs of a Book; the server sends every Book on the Shelf, in Shelf order. */
export type ScreenBook = {
  slug: string;
  /** The printed Title, in the Book language (ADR-0005). */
  title: string;
  language: 'be' | 'ru';
  /** The Owner text in every Site language: the screen shows the Site language's, and switches it in place (#188). */
  texts: Pick<Book, 'titleTranslation' | 'description'>;
  /** The Cover as the Shelf shows it: the closed Book (#11). */
  cover: PageImage;
  /** Page images, Cover first, each as its web copies (smallest first), and the blur placeholder of each. */
  pages: ImageVariant[][];
  blurs: string[];
  /** The Back cover, which the Book closes on after the End card (#425): its web copies, blur placeholder and shape; none in a store seeded before it. */
  back?: { copies: ImageVariant[]; blur: string; aspect: number; band?: BackBand };
  /** A Page's width / height (the Cover may differ a little, and is fitted inside). */
  aspect: number;
  /** The Page beside the End card in a Spread: the endpaper's left half (#459). */
  lastBack?: number;
  /** Each Page's Crops, `bars` and `sides`, the Cover's place empty: what a phone shows (PhoneBook.tsx). */
  crops: (Crop[] | undefined)[];
  bars: ([string, string][] | undefined)[];
  sides: ([string, string] | undefined)[];
  /** The Pages as a phone held upright has them: some have a picture of their own (PhoneBook.tsx). */
  upright: Pick<ScreenBook, 'pages' | 'blurs' | 'crops' | 'bars' | 'sides'>;
  /** Each picture's text for a screen reader (#438), by `openAt`'s numbers: the Cover, the Pages, none for the End card, the Back cover. */
  pageTexts: (PageText | undefined)[];
  end: End;
};

/** The shapes (width / height) `bookPlaces` and the curl draw a Book by: its Pages', its Cover's and its Back cover's. */
export const shapeOf = ({ aspect, cover, back }: ScreenBook) => ({
  aspect,
  coverAspect: cover.w / cover.h,
  backAspect: back?.aspect,
});

/**
 * The Page on the last Sheet's back, beside the End card (#459): the endpaper's left half. A Print PDF has one endpaper
 * for the Book's first Spread and its last, so where the Pastedown is the very picture of the first Spread's right Page,
 * its left Page is the other half. Counted with the Cover, as `pages` here.
 */
const endpaperLeft = (b: Book) =>
  b.pastedown && b.pages[1]?.variants[0]?.webp === b.pastedown.variants[0]?.webp ? 1 : undefined;

/** The Pages' pictures, the Cover first, and what a phone needs to lay them on its screen. */
const pictures = (cover: PageImage, pages: PageImage[]) => ({
  pages: [cover, ...pages].map(viewerCopies),
  blurs: [cover, ...pages].map((p) => p.blurDataURL),
  crops: [undefined, ...pages.map((p) => p.crops)],
  bars: [undefined, ...pages.map((p) => p.bars)],
  sides: [undefined, ...pages.map((p) => p.sides)],
});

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
    ...pictures(b.cover, b.pages),
    upright: pictures(
      b.cover,
      b.pages.map((p) => p.phone ?? p),
    ),
    back: b.backCover && {
      copies: viewerCopies(b.backCover),
      blur: b.backCover.blurDataURL,
      aspect: b.backCover.w / b.backCover.h,
      band: b.backSpineWidth ? { width: b.backSpineWidth, side: b.backSpineSide ?? 'right' } : undefined,
    },
    lastBack: endpaperLeft(b),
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
