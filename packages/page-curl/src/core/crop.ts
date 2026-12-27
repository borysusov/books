// Where a Page lies on a phone's screen, which it fills edge to edge (docs/plan.md "Book on a phone"). No three.js here:
// the host's still image and the curl's textures both ask, so nothing moves when one takes the other's place.
import type { Rect } from './frame';

/** The part of a Page to show: shares of its width, and what happens to spare room (the store's `cropSchema`). */
export type Crop = {
  from: number;
  to: number;
  spareAbove?: number;
  keep?: 'left' | 'right';
  wordsAt?: [number, number];
};

/** The whole Page. */
export const WHOLE: Crop = { from: 0, to: 1 };
/** As much of the Page's middle as fills the screen, for a picture with no words. */
export const MIDDLE: Crop = { from: 0.5, to: 0.5 };

/**
 * The place, on a screen `w` × `h`, of a Page of shape `aspect` (w / h) that shows `crop`: as large as leaves the whole
 * Crop on the screen and nothing of the Page above or below it. A screen wider than the Crop shows more of the Page beside
 * it, one taller than the Page has spare height, and one wider than the whole Page spare width: strips in the colour of the
 * Page's edge fill both (`stripsAt`). Whole px at the edges, so two drawings of it agree.
 */
export function placeCrop(crop: Crop, aspect: number, { w, h }: { w: number; h: number }): Rect {
  const { from, to, spareAbove = 0.5, keep } = crop;
  // the share of the Page's width on the screen; no less than with the Page as tall as the screen
  const share = Math.max(to - from, w / (h * aspect));
  let left = keep === 'right' ? to - share : keep === 'left' ? from : (from + to - share) / 2;
  // the Page, and what of the Crop reaches past it
  const [start, end] = [Math.min(0, from), Math.max(1, to)];
  if (share <= end - start) left = Math.max(start, Math.min(end - share, left));
  else if (!keep) left = (start + end - share) / 2;
  const pageW = w / share;
  const pageH = pageW / aspect;
  const y = Math.round((h - pageH) * spareAbove);
  const x = Math.round(-left * pageW);
  return { x, y, w: Math.round(-left * pageW + pageW) - x, h: Math.round(y + pageH) - y };
}

/** The colour that carries each edge of a Page on, `#rrggbb` (the seed's `bars` and `sides`). */
export type EdgeColours = { top: string; bottom: string; left: string; right: string };
/**
 * A strip where a Page leaves its screen bare, in the colour of the edge there, and its join: `solid` of it, then clear
 * at the end it lies towards (`to`), over the picture.
 */
export type Strip = { r: Rect; to: 'top' | 'bottom' | 'left' | 'right'; colour: string; solid: number };
/** How far a strip fades over the picture, CSS px. */
const JOIN = 40;
/** How much of a strip's colour shows along its join, at even steps: slow at both ends, so neither shows a line. */
const FADE = [1, 0.95, 0.78, 0.5, 0.22, 0.05, 0];

/** The strips beside a Page at `page` on a screen `w` × `h`; none where it fills it. */
export function stripsAt(page: Rect, { w, h }: { w: number; h: number }, colours: EdgeColours): Strip[] {
  const { x, y } = page;
  const strip = (to: Strip['to'], colour: string, bare: number, along: number): Strip[] => {
    if (bare < 1) return [];
    const long = Math.min(bare + JOIN, along);
    const r = {
      top: { x: 0, y: h - long, w, h: long },
      bottom: { x: 0, y: 0, w, h: long },
      left: { x: w - long, y: 0, w: long, h },
      right: { x: 0, y: 0, w: long, h },
    }[to];
    return [{ r, to, colour, solid: bare / long }];
  };
  return [
    ...strip('bottom', colours.top, y, h),
    ...strip('top', colours.bottom, h - (y + page.h), h),
    ...strip('right', colours.left, x, w),
    ...strip('left', colours.right, w - (x + page.w), w),
  ];
}

/** A strip's gradient: each stop's place, 0 to 1, and its colour with its alpha, `#rrggbbaa`. */
export const fadeOf = ({ colour, solid }: Pick<Strip, 'colour' | 'solid'>): [number, string][] =>
  FADE.map((a, i) => [
    Math.min(1, solid + ((1 - solid) * i) / (FADE.length - 1)), // a canvas refuses a stop a rounding error past 1
    colour +
      Math.round(255 * a)
        .toString(16)
        .padStart(2, '0'),
  ]);

/** One stop of a Book on a phone, a Turn from the next: a Page's Crop, or a whole Page. `page` 0 is the Cover, which is never shown. */
export type Stop = { page: number; part: number; parts: number; crop: Crop };

/**
 * The Book on a phone's `screen`: upright a Page's Crop at a time, sideways whole Pages, a Spread of an upright Book.
 * `crops`: each Page's, the Cover first; none: the Page whole.
 */
export function phoneBook(
  { aspect, crops }: { aspect: number; crops: (Crop[] | undefined)[] },
  screen: { w: number; h: number },
): { spread: boolean; stops: Stop[] } {
  const sideways = screen.w > screen.h;
  const spread = sideways && aspect < 1;
  const whole = (page: number): Crop => (spread ? { ...WHOLE, keep: page % 2 ? 'right' : 'left' } : WHOLE);
  const stops = crops.flatMap((own, page) =>
    page === 0 || sideways || !own
      ? [{ page, part: 0, parts: 1, crop: whole(page) }]
      : own.map((crop, part) => ({ page, part, parts: own.length, crop })),
  );
  return { spread, stops };
}
