import { describe, expect, it } from 'vitest';
import { fitPage, openAt, pagesShown } from '../src/core/frame';

// [Pages shown, Sheets turned, left Page, right Page, see-through, End card]; null: an empty left half
type Row = [number, number, number | null, number, boolean, boolean];
const check = (count: number, spread: boolean, rows: Row[]) => {
  for (const [shown, turned, left, right, seeThrough, end] of rows)
    expect(openAt(shown, count, spread), `${shown} of ${count}`).toEqual({ turned, left, right, seeThrough, end });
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
        for (let i = 0; i <= (spread ? Math.ceil(count / 2) : count); i++) expect(openAt(pagesShown(i, count, spread), count, spread).turned).toBe(i);
  });
});

describe('fitPage: the Page, or the Spread, as large as fits, centred, in whole CSS px', () => {
  // [Page aspect (w / h), box w, box h, Spread] → what the viewer lays out (worked out with its fit before #121)
  const table: [number, number, number, boolean, ReturnType<typeof fitPage>][] = [
    [0.75, 390.6, 700.4, false, { w: 390, h: 520, x: 0, y: 90, pageW: 390, pageLong: 520 }], // a phone, fractional box
    [0.7071, 355.3, 561.9, false, { w: 355, h: 502, x: 0, y: 29, pageW: 355, pageLong: 502 }],
    [0.75, 1280, 700.5, true, { w: 1050, h: 700, x: 115, y: 0, pageW: 525, pageLong: 700 }], // a Spread
    [0.71, 1300, 601, true, { w: 853, h: 601, x: 223, y: 0, pageW: 426.5, pageLong: 601 }], // an odd Spread width
    [0.7, 1179.5, 640.7, true, { w: 896, h: 640, x: 141, y: 0, pageW: 448, pageLong: 640 }],
    [1.4, 1000, 1000, false, { w: 1000, h: 714, x: 0, y: 143, pageW: 1000, pageLong: 1000 }], // a wide Page
    [0.5, 800, 600, false, { w: 300, h: 600, x: 250, y: 0, pageW: 300, pageLong: 600 }], // a tall Page
  ];
  it.each(table)('aspect %s in %s×%s, Spread %s', (aspect, w, h, spread, want) => {
    expect(fitPage(aspect, { w, h }, spread)).toEqual(want);
  });
});
