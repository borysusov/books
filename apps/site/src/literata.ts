import { Literata } from 'next/font/google';
import { useSyncExternalStore } from 'react';

/**
 * The site's one web font, for the Book info (#389) and the End card's label (#392). Never preloaded, as the Shelf's
 * first visit and the Opening come first: whoever shows it loads it.
 */
export const literata = Literata({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  style: ['normal', 'italic'],
  axes: ['opsz'],
  preload: false,
  adjustFontFallback: false,
  fallback: ['Georgia', 'serif'],
});

/** Loads the font for `text`: true once it is in, false when it fails or takes over a second. */
export const loadLiterata = (text: string, styles = ['normal', 'italic']) =>
  Promise.race([
    Promise.all(styles.map((style) => document.fonts.load(`${style} 16px ${literata.style.fontFamily}`, text))).then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => setTimeout(resolve, 1000, false)),
  ]);

let onEndCards = false;
const endCards = new Set<() => void>();

/** Sets every End card in Literata at once: the live one, the still image and the cube's faces. */
export function setEndCardsInLiterata() {
  onEndCards = true;
  endCards.forEach((update) => update());
}

/** The End card's font class: none, so the site's own font, until `setEndCardsInLiterata`. */
export const useEndCardFont = () =>
  useSyncExternalStore(
    (update) => {
      endCards.add(update);
      return () => endCards.delete(update);
    },
    () => (onEndCards ? literata.className : ''),
    () => '',
  );
