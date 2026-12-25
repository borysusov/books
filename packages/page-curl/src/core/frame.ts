// What a Book shows at a number of Pages shown, and where in its box, in whole CSS px. No three.js: the viewer,
// the Switch's static cube face and the web copy it loads all ask here, so the swap between them does not move (#74).

import { CORNER } from './look';

/** What shows at a position. Pages are indices, Cover 0; `right === count` is the End card, and past it nothing lies on the right. */
export type Open = {
  /** Sheets turned: the viewer's index. */
  turned: number;
  /** The left half of a Spread; null when empty (at the Cover) or showing one Page. */
  left: number | null;
  /** The right half of a Spread, or the one Page. */
  right: number;
  /** The left half is the front of the last Sheet of an odd count, seen through it: it has no back Page. */
  seeThrough: boolean;
  end: boolean;
  /** Closed on its Back cover, which lies left of the spine as the Cover lies right of it (#425). */
  back: boolean;
};

/** How many Sheets the Cover and the Pages make, without the back Board. */
const innerSheets = (count: number, spread: boolean) => (spread ? Math.ceil(count / 2) : count);

/**
 * What a Book of `count` Pages shows at `shown` Pages shown: a Spread shows whole Sheets turned. The page count is the
 * End card; one more is the Back cover, for a Book that has one (`hasBack`).
 */
export function openAt(shown: number, count: number, spread: boolean, hasBack = false): Open {
  if (hasBack && shown > count)
    return {
      turned: innerSheets(count, spread) + 1,
      left: null,
      right: count + 1,
      seeThrough: false,
      end: false,
      back: true,
    };
  const n = Math.min(shown, count);
  if (!spread) return { turned: n, left: null, right: n, seeThrough: false, end: n === count, back: false };
  const turned = Math.ceil(n / 2);
  const right = Math.min(2 * turned, count);
  const seeThrough = 2 * turned - 1 >= count; // the back of Sheet turned - 1 is past the last Page
  const left = turned === 0 ? null : seeThrough ? 2 * turned - 2 : 2 * turned - 1;
  return { turned, left, right, seeThrough, end: right === count, back: false };
}

/** The Pages shown at `turned` Sheets turned (what the viewer reports), the End card counting as `count` and the Back cover as one more. */
export const pagesShown = (turned: number, count: number, spread: boolean) =>
  turned > innerSheets(count, spread) ? count + 1 : spread ? Math.min(2 * turned, count) : turned;

/** A rectangle, CSS px. */
export type Rect = { x: number; y: number; w: number; h: number };
/**
 * The Book's box, CSS px. `room`: the part of the screen a closed Book fills (`bookPlaces`), measured from the box's top
 * left corner; without it a closed Book keeps the open one's size.
 */
export type Box = { w: number; h: number; room?: Rect };

/** The Board (the hard cover) shows this share of a Page's width round the Pages, on the three outer sides, none at the spine (docs/plan.md "Book frame"). */
export const BOARD = 0.03;

/**
 * The Page of shape `aspect` (w / h), or the Spread of two, in its Board, as large as fits in `box`, centred: the
 * Pages' size `w` × `h` and offset `x`, `y`, and the Board's edge `board`, all whole CSS px so they sit on the pixel
 * grid; `pageW` is one Page's width (half a Spread's, also whole) and `pageLong` a Page's long side, which
 * picks the web copy to load. A single Page's spine is its left edge: its Board is on the top, right and bottom.
 */
export function fitPage(aspect: number, box: Box, spread: boolean) {
  const bw = Math.floor(box.w);
  const bh = Math.floor(box.h);
  const sides = spread ? 2 : 1; // Board edges across
  const a = spread ? 2 * aspect : aspect;
  // the Pages' height at which the Book (Pages and Board) fits
  const fh = Math.min(bh / (1 + 2 * BOARD * aspect), bw / (a + sides * BOARD * aspect));
  // a Spread's width even, so the spine is on a whole px too: a box at half a px is snapped one way by CSS and drawn
  // exactly by WebGL, a px apart (#187)
  const w = spread ? 2 * Math.floor(fh * aspect) : Math.floor(fh * a);
  const h = Math.floor(fh);
  const pageW = spread ? w / 2 : w;
  const board = Math.floor(BOARD * pageW);
  const x = Math.floor((bw - w - sides * board) / 2) + (spread ? board : 0);
  const y = Math.floor((bh - h - 2 * board) / 2) + board;
  return { w, h, x, y, pageW, board, pageLong: Math.max(pageW, h) };
}

/**
 * The Cover's width in CSS px: the front Board is as tall as the Board's outline (`fitPage`: `h` + 2 × `board`) and has
 * the Cover image's own shape `coverAspect`, so the whole image shows, as on the Shelf (#198). It starts at the spine
 * and may reach a little past the Pages' Board on the outer side, as a printed Book's front board does. It never stops
 * short of the Board's edge (`pageW` + `board`): the Board would show past it as a strip, and widen when the Cover lands
 * on the left. A narrower Cover (the landscape Book's, ~1%) is widened and its image cropped top and bottom (#295).
 * The Back cover, the back Board, follows the same rule with its own shape (#425).
 */
export const coverWidth = (h: number, board: number, coverAspect: number, pageW: number) =>
  Math.max(Math.round((h + 2 * board) * coverAspect), pageW + board);

/**
 * Where the spine lies across the box, CSS px from its left: in the middle of a Spread, on the left of one Page. A Book
 * that shows one Page moves over as its back Board closes, so the Back cover lies where the Cover lay, mirrored (#425).
 */
export const spineAt = (
  { x, pageW }: Pick<ReturnType<typeof fitPage>, 'x' | 'pageW'>,
  box: Box,
  spread: boolean,
  back: boolean,
) => (spread ? x + pageW : back ? Math.floor(box.w) - x : x);

/** Above and below a closed Book: this share of its room's height, and at least so many px (#426). */
export const CLOSED_MARGIN = { share: 0.04, least: 16 } as const;

/**
 * A closed Book's front or back Board: `flat` where the curl's layout lays it, right or left of the open Book's spine;
 * `small` where it lies closed at the open Book's size (the Switch's cube); `large` where a closed Book stands.
 */
export type ClosedPlace = { flat: Rect; small: Rect; large: Rect };

/** A Board as high as `room` less the margin, its own shape, in the middle: only its sides may leave the room. */
function largeIn(room: Rect, { w, h }: Rect, ownWidth: number | undefined): Rect {
  const high = Math.max(1, Math.floor(room.h - 2 * Math.max(CLOSED_MARGIN.least, CLOSED_MARGIN.share * room.h)));
  const wide = Math.round(high * (ownWidth ?? w / h));
  return {
    x: Math.round(room.x + (room.w - wide) / 2),
    y: Math.round(room.y + (room.h - high) / 2),
    w: wide,
    h: high,
  };
}

/**
 * Every place a Book takes in `box`, in whole CSS px: open (`fit`), and closed on its Cover (`front`) and on its Back
 * cover (`back`), of the shapes `coverAspect` and `backAspect`; without one, the Board's outline. The curl, the still
 * images and the Switch's faces all read them here, so nothing moves when one takes another's place.
 */
export function bookPlaces(
  { aspect, coverAspect, backAspect }: { aspect: number; coverAspect?: number; backAspect?: number },
  box: Box,
  spread: boolean,
) {
  const fit = fitPage(aspect, box, spread);
  const { y, h, board, pageW } = fit;
  const closed = (own: number | undefined, back: boolean): ClosedPlace => {
    const least = pageW + board;
    const w = own ? coverWidth(h, board, own, pageW) : least;
    const at = (spine: number): Rect => ({ x: back ? spine - w : spine, y: y - board, w, h: h + 2 * board });
    const small = at(spineAt(fit, box, spread, back));
    return {
      flat: at(spineAt(fit, box, spread, false)),
      small,
      // one widened to the Board's edge keeps that shape
      large: box.room ? largeIn(box.room, small, own && w > least ? own : undefined) : small,
    };
  };
  return { fit, front: closed(coverAspect, false), back: closed(backAspect, true) };
}

/** The places of a Book whose Page (or Spread) fills `box` edge to edge, with no Board: a phone's (crop.ts). */
export function fullPlaces(box: Box, spread: boolean): ReturnType<typeof bookPlaces> {
  const pageW = Math.ceil(box.w / (spread ? 2 : 1));
  const h = Math.ceil(box.h);
  const w = spread ? 2 * pageW : pageW;
  const x = Math.floor((box.w - w) / 2);
  const y = Math.floor((box.h - h) / 2);
  const right = { x: spread ? x + pageW : x, y, w: pageW, h };
  const closed = { flat: right, small: right, large: right }; // never closed
  return { fit: { w, h, x, y, pageW, board: 0, pageLong: Math.max(pageW, h) }, front: closed, back: closed };
}

/** Moves and scales the open Book's plane: a point at p comes to `scale × p + move`. */
export type Zoom = { sx: number; sy: number; x: number; y: number };

/** The zoom that brings `from` onto `to`. */
export const zoomTo = (from: Rect, to: Rect): Zoom => {
  const [sx, sy] = [to.w / from.w, to.h / from.h];
  return { sx, sy, x: to.x - sx * from.x, y: to.y - sy * from.y };
};

const NO_ZOOM: Zoom = { sx: 1, sy: 1, x: 0, y: 0 };
/** From zoom `a` to `b`, `t` of the way: every point goes straight. The ends are exact. */
export const mixZoom = (a: Zoom, b: Zoom, t: number): Zoom => {
  const mix = (k: keyof Zoom) => (t === 1 ? b[k] : a[k] + (b[k] - a[k]) * t);
  return { sx: mix('sx'), sy: mix('sy'), x: mix('x'), y: mix('y') };
};

/** How far a Book is closed: 1 shut on its Cover (`front`) or its Back cover (`back`), 0 with that Board turned open. */
export type Closed = { front: number; back: number };

/**
 * The zoom of a Book closed so far, as its Board Turns: size and place go with the Board (#426). `grown`: 1, or less
 * while a closed Book grows from the open one's size, after a Switch.
 */
export function zoomAt(places: ReturnType<typeof bookPlaces>, { front, back }: Closed, grown = 1): Zoom {
  const shut = ({ flat, small, large }: ClosedPlace) => mixZoom(zoomTo(flat, small), zoomTo(flat, large), grown);
  const z = front ? mixZoom(NO_ZOOM, shut(places.front), front) : NO_ZOOM;
  if (!back) return z;
  const b = shut(places.back);
  // on top of the Cover's: both Boards move only when a Book is Turned through very fast
  const add = (k: keyof Zoom) => z[k] + (b[k] - NO_ZOOM[k]) * back;
  return front ? { sx: add('sx'), sy: add('sy'), x: add('x'), y: add('y') } : mixZoom(NO_ZOOM, b, back);
}

/** The Cover's rounded corners as the Shelf draws them (`.cover-picture` in the site's CSS), CSS px: at the spine, outside. */
export const COVER_CORNERS = [2, CORNER] as const;

/** The spine edge shaded on the Cover's front, as on the Shelf, CSS px. */
export const COVER_SPINE = 6;

/**
 * A Page image within 1% of the Page's shape fills it, stretched: the Page is whole px (`fitPage`), so "contain" would
 * leave a sliver of a margin that shows as a line at the spine (#187). Another shape is fitted inside ("contain").
 * The curl's textures and the Switch's static face both ask here, so they draw the same.
 */
export const fillsPage = (imageAspect: number, pageAspect: number) => Math.abs(imageAspect / pageAspect - 1) < 0.01;
