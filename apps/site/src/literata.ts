import { Literata } from 'next/font/google';
import { loadFont } from './load-font';

/**
 * The Book info's font (#389). Never preloaded, as the Shelf's first visit and the Opening come first: whoever shows it
 * loads it.
 */
export const literata = Literata({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  style: ['normal', 'italic'],
  axes: ['opsz'],
  preload: false,
  adjustFontFallback: false,
  fallback: ['Georgia', 'serif'],
});

/** Loads the font for `text`: true once it is in, false when it fails or takes over `ms`. */
export const loadLiterata = (text: string, ms?: number) =>
  loadFont(
    ['normal', 'italic'].map((style) => `${style} 16px ${literata.style.fontFamily}`),
    text,
    ms,
  );
