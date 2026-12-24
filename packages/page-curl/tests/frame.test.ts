import { describe, expect, it } from 'vitest';
import {
  bookPlaces,
  coverWidth,
  fillsPage,
  fitPage,
  openAt,
  pagesShown,
  spineAt,
  zoomAt,
  type Rect,
} from '../src/core/frame';

// [Pages shown, Sheets turned, left Page, right Page, see-through, End card]; null: an empty left half
type Row = [number, number, number | null, number, boolean, boolean];
const check = (count: number, spread: boolean, rows: Row[]) => {
  for (const [shown, turned, left, right, seeThrough, end] of rows)
    expect(openAt(shown, count, spread), `${shown} of ${count}`).toEqual({
      turned,
      left,
      right,
      seeThrough,
      end,
      back: false,
    });
};

describe('openAt: what a Book shows at Pages shown n', () => {
  it('one Page: Page n, the End card after the last', () => {
    check(3, false, [
      [0, 0, null, 0, false, false],
      [1, 1, null, 1, false, false],
      [2, 2, null, 2, false, false],
      [3, 3, null, 3, false, true],
      [5, 3, null, 3, false, true], // past the last Page
    ]);
  });

  it('a Spread of an even count: whole Sheets turned, the left Page is the back of the last one', () => {
    check(4, true, [
      [0, 0, null, 0, false, false],
      [1, 1, 1, 2, false, false], // an odd n shows the Spread it is on
      [2, 1, 1, 2, false, false],
      [3, 2, 3, 4, false, true],
      [4, 2, 3, 4, false, true],
      [9, 2, 3, 4, false, true],
    ]);
  });

  it('a Spread of an odd count: the last Sheet has no back Page and lies see-through', () => {
    check(5, true, [
      [0, 0, null, 0, false, false],
      [2, 1, 1, 2, false, false],
      [4, 2, 3, 4, false, false],
      [5, 3, 4, 5, true, true],
      [7, 3, 4, 5, true, true],
    ]);
  });

  it('pagesShown is the Pages shown the viewer reports at a Sheets-turned count, and opens there again', () => {
    expect([0, 1, 2, 3].map((i) => pagesShown(i, 5, true))).toEqual([0, 2, 4, 5]);
    expect([0, 1, 2].map((i) => pagesShown(i, 2, false))).toEqual([0, 1, 2]);
    for (const spread of [false, true])
      for (const count of [1, 2, 5, 6])
        for (let i = 0; i <= (spread ? Math.ceil(count / 2) : count); i++)
          expect(openAt(pagesShown(i, count, spread), count, spread).turned).toBe(i);
  });
});

describe('openAt: a Book with a Back cover closes one step after its End card (#425)', () => {
  it.each([
    [5, true, 4],
    [4, true, 3],
    [4, false, 5],
  ])('%s Pages, Spread %s: closed at %s Sheets turned, with no Page on either side', (count, spread, turned) => {
    expect(openAt(count, count, spread, true)).toEqual(openAt(count, count, spread)); // the End card as before
    const closed = openAt(count + 1, count, spread, true);
    expect(closed).toMatchObject({ turned, left: null, end: false, back: true });
    expect(closed.right).toBeGreaterThan(count);
    expect(pagesShown(turned, count, spread)).toBe(count + 1); // and the viewer reports it so
    expect(pagesShown(turned - 1, count, spread)).toBe(count);
  });
});

describe('spineAt: where the spine lies', () => {
  const box = { w: 390.6, h: 700.4 };
  it('one Page: on its left; closed on the Back cover, the Book lies where the Cover did, mirrored (#425)', () => {
    const fit = fitPage(0.7, { w: 390.6, h: 500 }, false);
    const front = spineAt(fit, box, false, false);
    expect(front).toBe(fit.x);
    expect(fit.x).toBeGreaterThan(0);
    expect(spineAt(fit, box, false, true)).toBe(390 - front); // as far from the right as the Cover's from the left
  });

  it('a Spread keeps it in the middle', () => {
    const fit = fitPage(0.75, { w: 1280, h: 700.5 }, true);
    for (const back of [false, true]) expect(spineAt(fit, { w: 1280, h: 700.5 }, true, back)).toBe(fit.x + fit.pageW);
  });
});

describe('fitPage: the Page, or the Spread, in its Board, as large as fits, centred, in whole CSS px', () => {
  // [Page aspect (w / h), box w, box h, Spread] → the Pages' place, and the Board's edge round them
  const table: [number, number, number, boolean, ReturnType<typeof fitPage>][] = [
    [0.75, 390.6, 700.4, false, { w: 378, h: 504, x: 0, y: 98, pageW: 378, board: 11, pageLong: 504 }], // a phone, fractional box
    [0.75, 1280, 700.5, true, { w: 1004, h: 669, x: 138, y: 15, pageW: 502, board: 15, pageLong: 669 }], // a Spread
    [0.71, 1300, 601, true, { w: 818, h: 576, x: 241, y: 12, pageW: 409, board: 12, pageLong: 576 }],
    [1.4, 1000, 1000, false, { w: 970, h: 693, x: 0, y: 153, pageW: 970, board: 29, pageLong: 970 }], // a wide Page
    [0.5, 800, 600, false, { w: 291, h: 582, x: 250, y: 9, pageW: 291, board: 8, pageLong: 582 }], // a tall Page
  ];
  it.each(table)('aspect %s in %s×%s, Spread %s', (aspect, w, h, spread, want) => {
    expect(fitPage(aspect, { w, h }, spread)).toEqual(want);
  });

  it.each(table)(
    'the Board shows ~3%% of a Page width on the three outer sides, and the whole Book fits: aspect %s in %s×%s, Spread %s',
    (aspect, bw, bh, spread) => {
      const { w, h, x, y, pageW, board } = fitPage(aspect, { w: bw, h: bh }, spread);
      expect(board).toBe(Math.floor(0.03 * pageW));
      const left = spread ? x - board : x; // none at the spine: a single Page's left edge is the spine
      expect(left).toBeGreaterThanOrEqual(0);
      expect(y - board).toBeGreaterThanOrEqual(0);
      expect(x + w + board).toBeLessThanOrEqual(Math.floor(bw));
      expect(y + h + board).toBeLessThanOrEqual(Math.floor(bh));
      // centred: the space left over on either side differs by at most a px
      expect(Math.abs(left - (Math.floor(bw) - x - w - board))).toBeLessThanOrEqual(1);
      expect(Math.abs(y - board - (Math.floor(bh) - y - h - board))).toBeLessThanOrEqual(1);
    },
  );
});

describe('fillsPage', () => {
  it('a Page image of the Page shape fills its whole-px Page, so no sliver of margin is left at the spine (#187)', () => {
    const { pageW, h } = fitPage(0.79, { w: 1460, h: 709.625 }, true); // whole px: a little off the image
    expect(pageW / h).not.toBe(0.79);
    expect(fillsPage(0.79, pageW / h)).toBe(true);
    expect(fillsPage(0.6, pageW / h)).toBe(false); // a Page of another shape is fitted inside
  });
});

it('a Spread is an even number of px wide, so its spine is on a whole px as well (#187)', () => {
  for (let bw = 1400; bw < 1520; bw++) {
    const { w, pageW, x } = fitPage(0.79, { w: bw, h: 709.625 }, true);
    expect(w % 2).toBe(0);
    expect(Number.isInteger(x + pageW)).toBe(true);
  }
});

it('the Cover is as tall as the Board and keeps its own shape, so none of it is cropped (#198)', () => {
  const { h, board, pageW } = fitPage(0.7917, { w: 1228, h: 650 }, false);
  const w = coverWidth(h, board, 0.797, pageW);
  expect(Number.isInteger(w)).toBe(true);
  expect(Math.abs(w / (h + 2 * board) - 0.797)).toBeLessThan(0.002);
  expect(w).toBeGreaterThan(pageW + board); // past the Pages' Board: the Board's outline is narrower than the Cover
});

it('a Cover narrower than the Board reaches its edge, so no Board shows past it (#295)', () => {
  // the landscape Book's shapes: Pages 1.284, Cover 1.222
  const { h, board, pageW } = fitPage(1.284, { w: 1228, h: 650 }, true);
  expect(Math.round((h + 2 * board) * 1.222)).toBeLessThan(pageW + board);
  expect(coverWidth(h, board, 1.222, pageW)).toBe(pageW + board);
});

describe('bookPlaces: a closed Book fills the height of the screen (#426)', () => {
  // the ticket's setups, each with the Book's box in it as the site lays it out
  const setups: [string, number, number][] = [
    ['small phone', 320, 568],
    ['phone', 390, 844],
    ['large phone', 430, 932],
    ['phone on its side', 844, 390],
    ['tablet', 768, 1024],
    ['tablet on its side', 1024, 768],
    ['laptop', 1280, 800],
    ['laptop', 1440, 900],
    ['laptop', 1512, 860],
    ['large', 1920, 1080],
    ['very wide', 2560, 1080],
  ];
  const books = [
    ['portrait', { aspect: 0.7917, coverAspect: 0.797, backAspect: 0.81 }],
    ['landscape', { aspect: 1.284, coverAspect: 1.222, backAspect: 1.3 }], // its Cover is widened to the Board's edge
  ] as const;
  const at = (w: number, h: number) => {
    const [left, top, right, bottom] = h < 500 ? [48, 0, 48, 44] : w < 640 ? [4, 44, 4, 44] : [4, 121.6, 48, 48];
    const box = { w: w - left - right, h: h - top - bottom, room: { x: -left, y: -top, w, h } };
    return { box, spread: w > h && h >= 500, left, top };
  };
  const table = setups.flatMap(([name, w, h]) => books.map(([shape, book]) => [name, w, h, shape, book] as const));

  it.each(table)('%s %s×%s, a %s Book, at the Cover and at the Back cover', (_, w, h, __, book) => {
    const { box, spread, left, top } = at(w, h);
    const places = bookPlaces(book, box, spread);
    const margin = Math.max(16, 0.04 * h);
    for (const { small, large } of [places.front, places.back]) {
      for (const v of [...Object.values(small), ...Object.values(large)]) expect(Number.isInteger(v)).toBe(true);
      expect(large.h).toBe(Math.floor(h - 2 * margin));
      expect(Math.abs(large.y + top - margin)).toBeLessThanOrEqual(1);
      // in the middle: what the screen cuts, it cuts alike on both sides
      expect(Math.abs(2 * (large.x + left) + large.w - w)).toBeLessThanOrEqual(1);
      // never stretched: within a px of the small one's shape
      expect(Math.abs(large.w - (small.w * large.h) / small.h)).toBeLessThanOrEqual(large.h / small.h + 0.5);
    }
  });

  it.each(table)(
    '%s %s×%s, a %s Book: the zoom lands each Board on its place, and open on none',
    (_, w, h, __, book) => {
      const { box, spread } = at(w, h);
      const places = bookPlaces(book, box, spread);
      const seen = (r: Rect, z: ReturnType<typeof zoomAt>) => [
        z.sx * r.x + z.x,
        z.sy * r.y + z.y,
        z.sx * r.w,
        z.sy * r.h,
      ];
      const same = (a: number[], r: Rect) => [r.x, r.y, r.w, r.h].forEach((v, i) => expect(a[i]).toBeCloseTo(v, 9));
      expect(zoomAt(places, { front: 0, back: 0 })).toEqual({ sx: 1, sy: 1, x: 0, y: 0 });
      for (const [closed, { flat, small, large }] of [
        [{ front: 1, back: 0 }, places.front],
        [{ front: 0, back: 1 }, places.back],
      ] as const) {
        same(seen(flat, zoomAt(places, closed)), large);
        same(seen(flat, zoomAt(places, closed, 0)), small); // as the Switch's cube leaves it
      }
    },
  );

  it("with no room, as in Edit mode, a closed Book keeps the open one's size", () => {
    const { front, back } = bookPlaces(books[0][1], { w: 1228, h: 629 }, true);
    expect(front.large).toEqual(front.small);
    expect(back.large).toEqual(back.small);
  });

  it('a safe area moves it: the margin is measured inside', () => {
    const { front } = bookPlaces(books[0][1], { w: 382, h: 700, room: { x: -4, y: -44, w: 390, h: 760 } }, false);
    expect(Math.abs(front.large.y - (-44 + 30.4))).toBeLessThanOrEqual(1);
    expect(front.large.h).toBe(Math.floor(760 - 0.08 * 760));
  });
});
