// The End card's colours (#73, #392, docs/plan.md "End card look"), from what the seed takes from the Book's Cover.
import { contrast, hex, luminance, rgb, type Book } from '@books/books';

/** A Book stored before the seed took a tone gets a neutral warm grey. */
export const FALLBACK_TONE = '#8a8178';
/** The label, warm paper for every Book. */
export const PAPER = '#f7f1e3';
const DARK = '#1b1b1b';

const mix = (a: string, b: string, t: number) => hex(rgb(a).map((v, i) => v + (rgb(b)[i]! - v) * t));

/** `from` darkened by `start`, and further in 5% steps until it stands `ratio` off the label. */
function darkened(from: string, start: number, ratio: number) {
  for (let t = start; t < 1; t += 0.05) if (contrast(PAPER, mix(from, DARK, t)) >= ratio) return mix(from, DARK, t);
  return DARK;
}

/** The endpaper's 64px tile, leaves and dots by turns, over the Board's colour. */
const tile = (ground: string, leaf: string, dot: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='64' height='64'><path fill='${leaf}' d='M16 4c9 7 9 17 0 24c-9-7-9-17 0-24M48 36c9 7 9 17 0 24c-9-7-9-17 0-24'/><g fill='${dot}'><circle cx='48' cy='16' r='7'/><circle cx='16' cy='48' r='7'/></g><path stroke='${ground}' stroke-width='1.5' d='M16 8v18M48 40v18'/></svg>`,
  )}")`;

/**
 * The End card's custom properties for a Book's `tone` (the Board is the Cover's exact colour, as round every Page,
 * #208) and `endpaper` colours; one the Cover has not is made from the tone. `--primary` colours the e-mail button.
 */
export function endCardColours(tone = FALLBACK_TONE, endpaper: Book['endpaper'] = {}) {
  const light = luminance(tone) > 0.3;
  const other = light ? DARK : PAPER;
  const leaf = endpaper.leaf ?? mix(tone, other, 0.35);
  // all the text, and the button under its white label: a light tone darkened this far is a mere grey, the leaf's is not
  const ink = darkened(light ? leaf : tone, 0.4, 7);
  return {
    '--end-board': tone,
    '--end-pattern': tile(tone, leaf, endpaper.dot ?? mix(tone, other, 0.6)),
    '--end-paper': PAPER,
    '--end-line': darkened(tone, 0, 1.5), // the Board's colour; a light Board's darkened until the line shows
    '--end-ink': ink,
    '--primary': ink,
  };
}
