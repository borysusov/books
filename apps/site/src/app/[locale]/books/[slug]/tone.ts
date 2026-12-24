// The End card's colours (#73, #424, docs/plan.md "End card look"), from what the seed takes from the Book's Cover.
import { contrast, hex, rgb } from '@books/books';

/** A Book stored before the seed took a tone gets a neutral warm grey. */
export const FALLBACK_TONE = '#8a8178';
const WHITE = '#ffffff';
const BLACK = '#000000';

const mix = (a: string, b: string, t: number) => hex(rgb(a).map((v, i) => v + (rgb(b)[i]! - v) * t));

/** `from` mixed towards `to` in 1% steps until it stands `ratio` off `ground`; `to` itself when nothing before it does. */
function until(from: string, to: string, ratio: number, ground: string) {
  for (let t = 0; t < 1; t += 0.01) if (contrast(ground, mix(from, to, t)) >= ratio) return mix(from, to, t);
  return to;
}

/**
 * The End card's custom properties for a Book's `tone` and its Cover's spine `band`. The text lies on a small copy of the
 * Cover: the tone with the band along its spine; the Board is the tone too, the Cover's exact colour (#208). The button
 * takes the band's colour, moved only as far as it needs to stand 3:1 off the cover it lies on, with a little to spare
 * (3.3) for its shades under a pointer and pressed. A Cover with no band gives both from its tone.
 */
export function endCardColours(tone = FALLBACK_TONE, band?: string) {
  const dark = contrast(WHITE, tone) >= 4.5;
  const away = dark ? WHITE : BLACK;
  const button = until(band ?? tone, away, 3.3, tone);
  const label = contrast(WHITE, button) >= 4.5 ? WHITE : until(tone, BLACK, 5, button);
  /** The first of the button's shades by `steps` that keeps its label at 4.5:1 and itself at 3:1; else its own colour. */
  const state = (...steps: [string, number][]) =>
    steps.map(([to, t]) => mix(button, to, t)).find((c) => contrast(c, label) >= 4.5 && contrast(c, tone) >= 3) ??
    button;
  return {
    '--end-board': tone,
    '--end-ink': dark ? WHITE : until(band ?? tone, BLACK, 11, tone),
    '--end-spine': band ?? button,
    '--end-button': button,
    '--end-button-label': label,
    '--end-button-hover': state([WHITE, 0.16], [BLACK, 0.18]),
    '--end-button-press': state([BLACK, 0.07], [BLACK, 0.04], [WHITE, 0.07]),
  };
}
