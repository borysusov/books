// Safari's bars take an open Page's colours (globals.css `[data-bars]`) and go back to the site's. The Book screen and the
// layer it opens in (book-opens.ts) both set them, in turn.

/** Longer than the bars' way back to the site's colour (globals.css `[data-bars]`). */
const BARS_MS = 600;
let leaving: ReturnType<typeof setTimeout> | undefined;

/** The bars are a Page's from now on, in the colours they have or get. */
export function holdBars() {
  clearTimeout(leaving);
  document.documentElement.dataset.bars = '';
}
export function showBars([top, bottom]: [string, string]) {
  holdBars();
  const { style } = document.documentElement;
  style.setProperty('--bar-top', top);
  style.setProperty('--bar-bottom', bottom);
}
/** Back to the site's colour. */
export function leaveBars() {
  const { style, dataset } = document.documentElement;
  style.removeProperty('--bar-top');
  style.removeProperty('--bar-bottom');
  clearTimeout(leaving);
  leaving = setTimeout(() => delete dataset.bars, BARS_MS);
}
