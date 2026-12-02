// What a Book shows at a number of Pages shown, and where in its box, in whole CSS px. No three.js: the viewer,
// the Switch's static cube face and the web copy it loads all ask here, so the swap between them does not move (#74).

/** What shows at a position. Pages are indices, Cover 0; `right === count` is the End card. */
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
};

/** What a Book of `count` Pages shows at `shown` Pages shown: a Spread shows whole Sheets turned. */
export function openAt(shown: number, count: number, spread: boolean): Open {
  const n = Math.min(shown, count);
  if (!spread) return { turned: n, left: null, right: n, seeThrough: false, end: n === count };
  const turned = Math.ceil(n / 2);
  const right = Math.min(2 * turned, count);
  const seeThrough = 2 * turned - 1 >= count; // the back of Sheet turned - 1 is past the last Page
  const left = turned === 0 ? null : seeThrough ? 2 * turned - 2 : 2 * turned - 1;
  return { turned, left, right, seeThrough, end: right === count };
}

/** The Pages shown at `turned` Sheets turned (what the viewer reports), the End card counting as `count`. */
export const pagesShown = (turned: number, count: number, spread: boolean) => (spread ? Math.min(2 * turned, count) : turned);

/** A box, CSS px. */
export type Box = { w: number; h: number };

/**
 * The Page of shape `aspect` (w / h), or the Spread of two, as large as fits in `box`, centred: its size `w` × `h`
 * and offset `x`, `y`, all whole CSS px so it sits on the pixel grid; `pageW` is one Page's width (half a Spread's,
 * so possibly half a px) and `pageLong` a Page's long side, which picks the web copy to load.
 */
export function fitPage(aspect: number, box: Box, spread: boolean) {
  const bw = Math.floor(box.w);
  const bh = Math.floor(box.h);
  const a = spread ? 2 * aspect : aspect;
  const fh = Math.min(bh, bw / a);
  const w = Math.floor(fh * a);
  const h = Math.floor(fh);
  const pageW = spread ? w / 2 : w;
  return { w, h, x: Math.floor((bw - w) / 2), y: Math.floor((bh - h) / 2), pageW, pageLong: Math.max(pageW, h) };
}
