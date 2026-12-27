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
  column?: { from: number; to: number; limit?: number };
  skip?: true;
};

/** The room left of a Crop's column of words, a share of the screen's width: 48 px of 402 (owner, 2026-12-27). */
export const COLUMN_MARGIN = 48 / 402;
/** A screen squarer than this, a folding phone's, shows a Crop with a column as any other: drawn larger, words would be cut. */
const SQUARISH = 3 / 4;

/** The whole Page. */
export const WHOLE: Crop = { from: 0, to: 1 };
/** As much of the Page's middle as fills the screen, for a picture with no words. */
export const MIDDLE: Crop = { from: 0.5, to: 0.5 };

/**
 * The place, on a screen `w` × `h`, of a Page of shape `aspect` (w / h) that shows `crop`: as large as leaves the whole
 * Crop on the screen and nothing of the Page above or below it. A screen wider than the Crop shows more of the Page beside
 * it, one taller than the Page has spare height, and one wider than the whole Page spare width: strips in the colour of the
 * Page's edge fill both (`stripsAt`). Whole px at the edges, so two drawings of it agree.
 *
 * A Crop with a `column` starts its words `COLUMN_MARGIN` from the left edge instead (less only where the Page's own edge is
 * nearer), with no less to their right; its `from`, `to` and `keep` do not count then. Where the Page (or the column's
 * `limit`) ends too soon for that, it is drawn larger, and what no longer fits is cut above and below, as `spareAbove` says.
 */
export function placeCrop(crop: Crop, aspect: number, { w, h }: { w: number; h: number }): Rect {
  const { from, to, spareAbove = 0.5, keep, column } = crop;
  // the share of the Page's width on the screen; no less than with the Page as tall as the screen
  const tall = w / (h * aspect);
  if (column && w / h < SQUARISH) {
    const { from: start, to: end, limit = 1 } = column;
    const share = Math.min(
      Math.max((end - start) / (1 - 2 * COLUMN_MARGIN), tall),
      (limit - start) / (1 - COLUMN_MARGIN),
      limit, // from the Page's own left edge
    );
    return at(Math.max(0, start - COLUMN_MARGIN * share), share);
  }
  const share = Math.max(to - from, tall);
  let left = keep === 'right' ? to - share : keep === 'left' ? from : (from + to - share) / 2;
  // the Page, and what of the Crop reaches past it
  const [start, end] = [Math.min(0, from), Math.max(1, to)];
  if (share <= end - start) left = Math.max(start, Math.min(end - share, left));
  else if (!keep) left = (start + end - share) / 2;
  return at(left, share);

  /** The Page's place with `share` of its width on the screen, from `left` on. */
  function at(left: number, share: number): Rect {
    const pageW = w / share;
    const pageH = pageW / aspect;
    const y = Math.round((h - pageH) * spareAbove);
    const x = Math.round(-left * pageW);
    return { x, y, w: Math.round(-left * pageW + pageW) - x, h: Math.round(y + pageH) - y };
  }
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

/** A Page with these Crops is not on a phone, except sideways beside one that is. */
export const skipped = (crops?: Crop[]) => !!crops?.every((crop) => crop.skip);

/**
 * The Book on a phone's `screen`: upright a Page's Crop at a time, sideways whole Pages, a Spread of an upright Book.
 * `crops`: each Page's, the Cover first; none: the Page whole. A Crop marked `skip` is left out, sideways a Page whose
 * every Crop is, and a Spread where both its Pages are: a printed Spread is never split. `part` stays the Crop's place in the store.
 */
export function phoneBook(
  { aspect, crops }: { aspect: number; crops: (Crop[] | undefined)[] },
  screen: { w: number; h: number },
): { spread: boolean; stops: Stop[] } {
  const sideways = screen.w > screen.h;
  const spread = sideways && aspect < 1;
  const whole = (page: number): Crop => (spread ? { ...WHOLE, keep: page % 2 ? 'right' : 'left' } : WHOLE);
  /** The other Page of a printed Spread: 1 and 2, 3 and 4, … */
  const beside = (page: number) => (page % 2 ? Math.min(page + 1, crops.length - 1) : page - 1);
  const stops = crops.flatMap((own, page) => {
    if (page === 0) return [{ page, part: 0, parts: 1, crop: whole(page) }];
    if (skipped(own) && (!spread || skipped(crops[beside(page)]))) return [];
    if (sideways || !own) return [{ page, part: 0, parts: 1, crop: whole(page) }];
    const shown = own.flatMap((crop, part) => (crop.skip ? [] : [{ page, part, crop }]));
    return shown.map((stop) => ({ ...stop, parts: shown.length }));
  });
  return { spread, stops };
}
