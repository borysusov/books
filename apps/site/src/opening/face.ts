import type { PageImage } from '@books/books';
import { bookPlaces, type Box, type Rect } from '@books/page-curl/frame';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import type { Pastedown } from '../end-card';

/** Every web copy of a Page: the viewer picks one for the device (docs/plan.md "Textures"). */
export const viewerCopies = (img: PageImage): ImageVariant[] =>
  img.variants.map(({ w, h, webp }) => ({ w, h, url: webp }));

/** A Book's Page shape (width / height): the Cover may be a little larger (#67). */
export const pageAspect = (b: { cover: PageImage; pages: PageImage[] }) =>
  (b.pages[0] ?? b.cover).w / (b.pages[0] ?? b.cover).h;

/** Page `i` of a Book as the web copy the curl loads for it in `box`, so a static face and the curl share the cache: the Cover's is the closed Book's, which is large (#426). */
export const copyUrl = (book: { aspect: number; pages: ImageVariant[][] }, i: number, spread: boolean, box: Box) => {
  const cover = book.pages[0]![0]!;
  const { fit, front } = bookPlaces({ aspect: book.aspect, coverAspect: cover.w / cover.h }, box, spread);
  return pickForDevice(book.pages[i]!, i ? fit.pageLong : Math.max(front.large.w, front.large.h)).url;
};

/** The Pastedown as the web copy the first Spread's right Page has, which it is in a Book with one endpaper: already here. */
export const pastedownUrl = (book: { aspect: number; end: { pastedown?: Pastedown } }, spread: boolean, box: Box) =>
  book.end.pastedown &&
  pickForDevice(book.end.pastedown.copies, bookPlaces({ aspect: book.aspect }, box, spread).fit.pageLong).url;

/**
 * The part of the screen a closed Book fills, measured from `el`'s top left corner: the Book screen less the safe area
 * above and below. None on the edit Book screen, where the Book would cover the fields being edited.
 */
export function roomOf(el: Element): Rect | undefined {
  const screen = el.closest<HTMLElement>('.book-screen');
  if (!screen || 'edit' in screen.dataset) return undefined;
  const from = el.getBoundingClientRect();
  const r = screen.getBoundingClientRect();
  const { paddingTop, paddingBottom } = getComputedStyle(screen); // the safe area
  const [top, bottom] = [parseFloat(paddingTop) || 0, parseFloat(paddingBottom) || 0];
  return { x: r.left - from.left, y: r.top - from.top + top, w: r.width, h: r.height - top - bottom };
}

/** `el` as the Book's box. */
export function boxOf(el: Element): Box {
  const { width: w, height: h } = el.getBoundingClientRect();
  return { w, h, room: roomOf(el) };
}
