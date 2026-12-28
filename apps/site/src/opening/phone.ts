import type { Crop } from '@books/books';
import {
  COLUMN_MARGIN,
  fadeOf,
  phoneBook,
  placeCrop,
  skipped,
  stripsAt,
  WHOLE,
  type Stop,
  type Strip,
} from '@books/page-curl/crop';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import type { Rect } from '@books/page-curl/frame';
import { glassBars, type Size } from './safari-bars';

/** What a phone needs of a Book's Pages, the Cover first (docs/plan.md "Book on a phone"). */
export type PhonePages = {
  aspect: number;
  pages: ImageVariant[][];
  crops: (Crop[] | undefined)[];
  /** The Page beside the End card in a Spread (`ScreenBook.lastBack`). */
  lastBack?: number;
};
/** The colours beside a Page: above and below each of its Crops (`bars`), and left and right of it (`sides`). */
export type PageColours = {
  bars: ([string, string][] | undefined)[];
  sides: ([string, string] | undefined)[];
};

/**
 * The Book as this screen turns it, and the size of one of its Pages on it. `lastBack`: the stop beside the End card in a
 * Spread. Where the phone skips that Page it is stop 0, the Cover's place: no Turn stops there, as a phone never shows the Cover.
 */
export function phoneView(book: PhonePages, screen: Size) {
  const { spread, stops } = phoneBook(book, screen);
  let lastBack: number | undefined;
  if (spread && book.lastBack !== undefined) {
    const { lastBack: page } = book;
    lastBack = Math.max(
      0,
      stops.findIndex((stop, i) => i > 0 && stop.page === page),
    );
    if (!lastBack) stops[0] = { page, part: 0, parts: 1, crop: { ...WHOLE, keep: page % 2 ? 'right' : 'left' } };
  }
  return { spread, stops, lastBack, size: { w: Math.ceil(screen.w / (spread ? 2 : 1)), h: Math.ceil(screen.h) } };
}

/** The web copy of a Page shown at `place`: the one the curl loads for it, so both share it. */
export const phoneCopy = (copies: ImageVariant[], place: Rect) => pickForDevice(copies, Math.max(place.w, place.h)).url;

/** The back button's room under the status bar, and the least room between words and a bar. */
const BACK = 64;
const GAP = 10;

/**
 * A stop's place on a phone's Page of `size`, which lies under `bars` too. A column of words has the same room on both sides
 * on any window: one too short for its Page cuts it below. Words keep clear of the bars and of the back button: where they
 * would not, the Page is lower, or as much smaller as they need.
 */
export function stopPlace(book: PhonePages, { crop }: Stop, size: Size, bars = glassBars()): Rect {
  const place = placeCrop(crop, book.aspect, size);
  if (!crop.wordsAt) return place;
  const { column, spareAbove = 0.5 } = crop;
  const [first, last] = crop.wordsAt;
  const from = bars.top + BACK;
  const to = size.h - bars.bottom - GAP;
  const evenly = column ? (size.w * (1 - 2 * COLUMN_MARGIN)) / (column.to - column.from) / book.aspect : 0;
  const h = Math.round(Math.min(Math.max(place.h, evenly), (to - from) / (last - first)));
  const y = Math.round(Math.max(from - first * h, Math.min((size.h - h) * spareAbove, to - last * h)));
  return { ...placeCrop({ ...crop, spareAbove: 0 }, book.aspect, { w: size.w, h }), y };
}

/** The strips that fill the screen beside a Page at `place`, in the colours the store has for it. */
export const stripsBeside = (place: Rect, size: Size, bars?: [string, string], sides?: [string, string]): Strip[] =>
  bars && sides ? stripsAt(place, size, { top: bars[0], bottom: bars[1], left: sides[0], right: sides[1] }) : [];
export const stopStrips = (book: PhonePages & PageColours, stop: Stop, size: Size) =>
  stripsBeside(stopPlace(book, stop, size), size, book.bars[stop.page]?.[stop.part], book.sides[stop.page]);

/** A strip's fade, as CSS. */
export const stripGradient = (strip: Strip) => {
  const stops = fadeOf(strip).map(([at, colour]) => `${colour} ${at * 100}%`);
  return `linear-gradient(to ${strip.to}, ${stops.join(', ')})`;
};

/** A place in a Book: a printed Page and which of its Crops, or past the last one the End card (`page` the count). */
export type Position = { page: number; part: number };
export const FIRST_PAGE: Position = { page: 1, part: 0 };

/** The Pages shown (the curl's count) for a position: its own stop, else the Page's last one, else the next Page's; past them all the End card. */
export function pagesShownAt({ page, part }: Position, stops: Stop[]): number {
  // stop 0 is the Cover's place, which a phone never shows
  const exact = stops.findIndex((stop, i) => i > 0 && stop.page === page && stop.part >= part);
  if (exact > 0) return exact;
  const samePage = stops.findLastIndex((stop, i) => i > 0 && stop.page === page);
  if (samePage > 0) return samePage;
  const nextPage = stops.findIndex((stop, i) => i > 0 && stop.page > page);
  return nextPage > 0 ? nextPage : stops.length;
}

/** How many of a Book's Pages the Shelf needs, to load the ones it opens with: to the end of the first Spread a phone shows. */
export const openingPages = (pages: { crops?: Crop[] }[]) => {
  const first = pages.findIndex((page) => !skipped(page.crops));
  return 2 * Math.floor(Math.max(0, first) / 2) + 2;
};

/** The pictures a phone's Book opens with: the first Page's it shows, or the first Spread's. */
export function phoneOpening(book: PhonePages, screen: Size): string[] {
  const { spread, stops, size } = phoneView(book, screen);
  return stops.slice(1, spread ? 3 : 2).map((stop) => phoneCopy(book.pages[stop.page]!, stopPlace(book, stop, size)));
}
