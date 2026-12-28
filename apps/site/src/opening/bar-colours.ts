// Safari's bars take an open Page's colours (globals.css `[data-bars]`) and go back to the site's. The Book screen and the
// layer it opens in (book-opens.ts) both set them, in turn.

const root = () => document.documentElement;

/** The bars are a Page's from now on, in the colours they have or get. */
export const holdBars = () => void (root().dataset.bars = '');
export function showBars([top, bottom]: [string, string]) {
  holdBars();
  root().style.setProperty('--bar-top', top);
  root().style.setProperty('--bar-bottom', bottom);
}
/** The bars fade to the site's colour. */
export function fadeBars() {
  root().style.removeProperty('--bar-top');
  root().style.removeProperty('--bar-bottom');
}
/** The bars are the site's again. */
export function leaveBars() {
  fadeBars();
  delete root().dataset.bars;
}
