import { zoomed } from '@books/page-curl/zoom';

// Safari on an iPhone shows the page under its own bars, and no unit or API tells how tall they are.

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
