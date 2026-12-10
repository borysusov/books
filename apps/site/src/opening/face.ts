import type { PageImage } from '@books/books';
import { fitPage, type Box } from '@books/page-curl/frame';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';

/** Every web copy of a Page: the viewer picks one for the device (docs/plan.md "Textures"). */
export const viewerCopies = (img: PageImage): ImageVariant[] =>
  img.variants.map(({ w, h, webp }) => ({ w, h, url: webp }));

/** A Book's Page shape (width / height): the Cover may be a little larger (#67). */
export const pageAspect = (b: { cover: PageImage; pages: PageImage[] }) =>
  (b.pages[0] ?? b.cover).w / (b.pages[0] ?? b.cover).h;

/** Page `i` of a Book as the web copy the curl loads for it in `box`, so a static face and the curl share the cache. */
export const copyUrl = (book: { aspect: number; pages: ImageVariant[][] }, i: number, spread: boolean, box: Box) =>
  pickForDevice(book.pages[i]!, fitPage(book.aspect, box, spread).pageLong).url;
