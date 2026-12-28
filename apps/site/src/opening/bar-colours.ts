import { onZoom, zoomed } from '@books/page-curl/zoom';
import { glassBars } from './safari-bars';

// Safari's bars while a Book opens, lies open and closes: the page itself shows under them, and what it leaves free has the
// open Page's colours (phone-book.css `[data-bars]`). The Opening's layer takes them (book-opens.ts), or the Book screen after a
// direct visit; whoever shows the Shelf again gives them back.

const root = () => document.documentElement;

/** Scrolled down by the status bar's height, the page lies under the clock: above its own top Safari shows only one colour. */
const reachUnderClock = () => {
  if (zoomed()) return;
  const { top } = glassBars(); // none once the phone is on its side
  root().style.setProperty('--under-clock', `${top}px`);
  root().toggleAttribute('data-glass', top > 0);
  if (Math.abs(scrollY - top) > 0.5) scrollTo({ top, behavior: 'instant' });
};

let stopHolding: (() => void) | undefined;
/** The bars are the Book's from now on, in the colours they have or are given. */
export function takeBars(colours?: [top: string, bottom: string]) {
  const { style, dataset } = root();
  dataset.bars = '';
  if (colours) {
    style.setProperty('--bar-top', colours[0]);
    style.setProperty('--bar-bottom', colours[1]);
  }
  if (stopHolding) return;
  reachUnderClock();
  addEventListener('scroll', reachUnderClock);
  addEventListener('resize', reachUnderClock);
  const stopZoom = onZoom(reachUnderClock); // zoomed out again
  stopHolding = () => {
    removeEventListener('scroll', reachUnderClock);
    removeEventListener('resize', reachUnderClock);
    stopZoom();
  };
}
/** The Book goes: what it leaves free fades to the site's colour. */
export function fadeBars() {
  root().style.removeProperty('--bar-top');
  root().style.removeProperty('--bar-bottom');
}
/** The bars are the site's again. */
export function leaveBars() {
  if (!stopHolding) return;
  stopHolding();
  stopHolding = undefined;
  fadeBars();
  scrollTo({ top: 0, behavior: 'instant' }); // while `data-glass` still lets it
  root().style.removeProperty('--under-clock');
  delete root().dataset.glass;
  delete root().dataset.bars;
}
