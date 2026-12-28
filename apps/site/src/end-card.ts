import { PT_Sans } from 'next/font/google';
import { WIDE } from './opening/Opening';

/** The End card's font, close to the printed Covers' own. Never preloaded, as Literata: it loads once a card has its class. */
export const ptSans = PT_Sans({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  weight: ['400', '700'],
  preload: false,
  adjustFontFallback: false,
  fallback: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
});

/** The Pastedown as `BookScreen` gets it: its web copies and its blur, and for a phone its `bars` and `sides`. */
export type Pastedown = {
  copies: { w: number; h: number; url: string }[];
  blur: string;
  bars?: [string, string][];
  sides?: [string, string];
};

/** The Pastedown's copies for the browser to pick from: the same for every drawing of a card, so it takes one for all. */
export const pastedownSource = ({ copies }: Pastedown) => ({
  srcSet: copies.map((c) => `${c.url} ${c.w}w`).join(', '),
  sizes: `${WIDE} 50vw, 100vw`,
});
