// What the End cards load once an open Book lies still, so after the Opening and its Cover Turn: their font and each
// Book's Pastedown (#392, #424). The live card, the still image and the cube's face take
// each at the same moment: the font only while no End card shows, the Pastedown as soon as it is in.
import { PT_Sans } from 'next/font/google';
import { useEffect, useSyncExternalStore } from 'react';
import { loadFont } from './load-font';
import { WIDE } from './opening/Opening';
import { loadPicture, pictureIn } from './opening/picture-store';

/** Close to the printed Covers' own font. Never preloaded, as Literata. */
const ptSans = PT_Sans({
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

let fontIn = false;
/** The Pastedowns that are in and decoded, by `srcSet`. */
const pastedownsIn = new Set<string>();
const cards = new Set<() => void>();
const subscribe = (update: () => void) => {
  cards.add(update);
  return () => cards.delete(update);
};
const updateCards = () => cards.forEach((update) => update());

/** Loads the End card's font: true once it is in, false when it fails or takes over a second. */
const loadEndCardFont = () =>
  // a letter of each file the Site languages need: Latin, Polish, Cyrillic
  loadFont(
    ['400', '700'].map((weight) => `${weight} 16px ${ptSans.style.fontFamily}`),
    'ałя',
  );

/**
 * Loads the End card's font once an open Book lies still, and sets every card in it: only while `when` holds, so while
 * none shows. A card the reader is on, or turning to, keeps the font it has (#392).
 */
export function useEndCardFontWhen(when: boolean) {
  useEffect(() => {
    if (!when) return;
    let still = true;
    void loadEndCardFont().then((loaded) => {
      if (!loaded || !still) return;
      fontIn = true;
      updateCards();
    });
    return () => {
      still = false;
    };
  }, [when]);
}

/** The End card's font class: none, so the site's own font, until the font is in. */
export const useEndCardFont = () =>
  useSyncExternalStore(
    subscribe,
    () => (fontIn ? ptSans.className : ''),
    () => '',
  );

/** One image for all three drawings of a card, so the browser takes the same copy for each. */
const sources = ({ copies }: Pastedown) => ({
  srcSet: copies.map((c) => `${c.url} ${c.w}w`).join(', '),
  sizes: `${WIDE} 50vw, 100vw`,
});

/**
 * Loads and decodes a Pastedown, then shows it on the Book's End cards, unless `still` says it may not change now;
 * until then, or if it fails, they show its blur.
 */
export async function loadPastedown(pastedown: Pastedown, still = () => true) {
  const source = sources(pastedown);
  if (pastedownsIn.has(source.srcSet)) return;
  await loadPicture(source);
  if (!pictureIn(source)) return;
  if (!still()) return;
  pastedownsIn.add(source.srcSet);
  updateCards();
}

/** The source of a Pastedown once it is in. */
export function usePastedown(pastedown: Pastedown | undefined) {
  const props = pastedown && sources(pastedown);
  const shown = useSyncExternalStore(
    subscribe,
    () => !!props && pastedownsIn.has(props.srcSet),
    () => false,
  );
  return shown ? props : undefined;
}
