// The End card's colours (#73, docs/plan.md "End card look"), from the Book's tone: the Cover's main colour, which the
// seed stores with the Book. Mixed in sRGB in 5% steps until the text on them reads at WCAG AA (4.5:1) for any tone.

/** A Book stored before the seed took a tone gets a neutral warm grey. */
export const FALLBACK_TONE = '#8a8178';
const PAPER = '#f4efe6'; // warm paper
const DARK = '#1b1b1b';
const INK = '#1d1d1f'; // heading, as on the rest of the site
const SECONDARY = '#4a4a4f'; // text and note: darker than the site's grey, as the endpaper is not white

type Rgb = number[];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c: Rgb) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a: string, b: string, t: number) => hex(rgb(a).map((v, i) => v + (rgb(b)[i]! - v) * t));
const luminance = (c: string) => {
  const [r, g, b] = rgb(c).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

/** The WCAG contrast ratio of two `#rrggbb` colours. */
export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** `from` mixed toward `to` by `start`, and further in 5% steps until `ok`. */
function toward(from: string, to: string, start: number, ok: (c: string) => boolean) {
  for (let t = start; t < 1; t += 0.05) if (ok(mix(from, to, t))) return mix(from, to, t);
  return to;
}

/**
 * The End card's custom properties for a Book's tone; `--primary` makes the e-mail button the deep tone. The board is
 * the Cover's exact colour, as round every Page (#208).
 */
export function endCardColours(cover = FALLBACK_TONE) {
  const tone = mix(cover, FALLBACK_TONE, 0.2); // muted, so a loud Cover does not make a loud card
  // the button: the tone deepened, further where its white label needs it
  const deep = toward(tone, DARK, 0.2, (c) => contrast('#ffffff', c) >= 4.5);
  // the endpaper: the tone softened toward warm paper, further where the text needs it
  const paper = toward(tone, PAPER, 0.78, (c) => contrast(SECONDARY, c) >= 4.5);
  return {
    '--end-board': cover,
    '--end-paper': framed(paper, cover),
    '--end-ink': INK,
    '--end-secondary': SECONDARY,
    '--primary': deep,
  };
}

/**
 * `paper`, lightened as little as needed to stand off the board as a frame, or where no white is light enough (a light
 * board), darkened; its text still readable. Lightened first: a grey endpaper looks dull.
 */
function framed(paper: string, board: string) {
  const ok = (c: string) => contrast(board, c) >= 1.25 && contrast(SECONDARY, c) >= 4.5;
  for (const to of ['#ffffff', DARK])
    for (let t = 0; t <= 1; t += 0.05) if (ok(mix(paper, to, t))) return mix(paper, to, t);
  return paper;
}
