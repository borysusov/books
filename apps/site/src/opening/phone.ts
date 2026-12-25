import type { Crop } from '@books/books';
import { phoneBook, placeCrop, type Stop } from '@books/page-curl/crop';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import type { Rect } from '@books/page-curl/frame';

/** What a phone needs of a Book's Pages, the Cover first (docs/plan.md "Book on a phone"). */
export type PhonePages = {
  aspect: number;
  pages: ImageVariant[][];
  crops: (Crop[] | undefined)[];
};
export type Size = { w: number; h: number };

/** The Book as this screen turns it, and the size of one of its Pages on it. */
export function phoneView(book: PhonePages, screen: Size) {
  const { spread, stops } = phoneBook(book, screen);
  return { spread, stops, size: { w: Math.ceil(screen.w / (spread ? 2 : 1)), h: Math.ceil(screen.h) } };
}

/** The web copy of a Page shown at `place`: the one the curl loads for it, so both share it. */
export const phoneCopy = (copies: ImageVariant[], place: Rect) => pickForDevice(copies, Math.max(place.w, place.h)).url;

/** A stop's place on a phone's Page of `size`. */
export const stopPlace = (book: PhonePages, stop: Stop, size: Size) => placeCrop(stop.crop, book.aspect, size);

/** The pictures a phone's Book opens with: Page 1's, or its first Spread's. */
export function phoneOpening(book: PhonePages, screen: Size): string[] {
  const { spread, stops, size } = phoneView(book, screen);
  return stops.slice(1, spread ? 3 : 2).map((stop) => phoneCopy(book.pages[stop.page]!, stopPlace(book, stop, size)));
}
