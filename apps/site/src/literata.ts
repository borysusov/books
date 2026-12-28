import { Literata } from 'next/font/google';

/** The Book info's font (#389). Never preloaded, as the Shelf's first visit and the Opening come first. */
export const literata = Literata({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  style: ['normal', 'italic'],
  axes: ['opsz'],
  preload: false,
  fallback: ['Georgia', 'serif'],
});
