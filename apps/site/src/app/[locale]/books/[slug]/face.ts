import { fitPage, type Box } from '@books/page-curl/frame';
import { pickForDevice } from '@books/page-curl/pick';
import type { ScreenBook } from './BookScreen';

/** Page `i` of a Book as the web copy the curl loads for it in `box`, so a static face and the curl share the cache. */
export const copyUrl = (book: ScreenBook, i: number, spread: boolean, box: Box) =>
  pickForDevice(book.pages[i]!, fitPage(book.aspect, box, spread).pageLong).url;
