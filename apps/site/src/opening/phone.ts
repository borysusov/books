import type { Crop } from '@books/books';
import { phoneBook, placeCrop, skipped, WHOLE, type Stop } from '@books/page-curl/crop';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import type { Rect } from '@books/page-curl/frame';
import { zoomed } from '@books/page-curl/zoom';

/** What a phone needs of a Book's Pages, the Cover first (docs/plan.md "Book on a phone"). */
export type PhonePages = {
  aspect: number;
  pages: ImageVariant[][];
  crops: (Crop[] | undefined)[];
  /** The Page beside the End card in a Spread (`ScreenBook.lastBack`). */
  lastBack?: number;
};
export type Size = { w: number; h: number };

/** What the browser's bars cover of the glass above and below the window, CSS px. */
export type Bars = { top: number; bottom: number };
const NO_BARS: Bars = { top: 0, bottom: 0 };
/** Safari's bottom bar, scrolled small: with it `100lvh` tells the status bar's height, which no unit does (Safari 26.4 and 27.0). */
const SMALL_BAR = 58;

/** The bars of a `screen` tall glass, with a window `h` tall, `large` with the bottom bar small. */
export function barsOf(screen: number, h: number, large: number): Bars {
  const covered = screen - h;
  if (covered < 40) return NO_BARS; // no bars: a page on the home screen
  const top = Math.max(20, Math.min(62, screen - large - SMALL_BAR));
  return { top, bottom: covered - top };
}

/** Safari itself: another browser's or an app's own bars on an iPhone show nothing of the page. */
const isSafari = () =>
  CSS.supports('-webkit-touch-callout', 'none') &&
  /Version\/\S+ .*Safari\//.test(navigator.userAgent) &&
  !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|Ddg\/|YaBrowser/.test(navigator.userAgent);

let measured: { key: string; bars: Bars } | undefined;
/** The bars the page itself shows under: Safari's, on an upright iPhone. Elsewhere none. */
export function glassBars(): Bars {
  if (!isSafari() || innerWidth > innerHeight) return NO_BARS;
  if (measured && zoomed()) return measured.bars; // the window counts smaller then
  if (innerWidth !== screen.width) return NO_BARS;
  const key = `${innerWidth}x${innerHeight}`;
  if (measured?.key !== key) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position: absolute; top: 0; visibility: hidden; height: 100lvh';
    document.documentElement.append(probe);
    measured = { key, bars: barsOf(screen.height, innerHeight, probe.offsetHeight) };
    probe.remove();
  }
  return measured.bars;
}

/** The room a phone's Book has: the window, and what the page shows under the browser's bars. */
export function glass(): Size {
  const { top, bottom } = glassBars();
  return { w: innerWidth, h: innerHeight + top + bottom };
}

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
 * A stop's place on a phone's Page of `size`, which lies under `bars` too. Its words keep clear of them and of the back
 * button: where they would not, the Page is lower, or as much smaller as they need.
 */
export function stopPlace(book: PhonePages, { crop }: Stop, size: Size, bars = glassBars()): Rect {
  const place = placeCrop(crop, book.aspect, size);
  if (!crop.wordsAt || !bars.top) return place;
  const [first, last] = crop.wordsAt;
  const from = bars.top + BACK;
  const to = size.h - bars.bottom - GAP;
  const h = Math.round(Math.min(place.h, (to - from) / (last - first)));
  const y = Math.round(Math.max(from - first * h, Math.min(place.y, to - last * h)));
  return { ...placeCrop({ ...crop, spareAbove: 0 }, book.aspect, { w: size.w, h }), y };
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
