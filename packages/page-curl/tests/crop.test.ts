import { describe, expect, it } from 'vitest';
import { COLUMN_MARGIN, fadeOf, MIDDLE, phoneBook, placeCrop, stripsAt, WHOLE, type Crop } from '../src/core/crop';

const UPRIGHT = [
  [320, 568],
  [375, 667],
  [390, 664],
  [390, 844],
  [430, 932],
] as const;
const SIZES = [...UPRIGHT, [844, 390]] as const;
const SHAPES = [0.79, 1.27];
const CROPS: Crop[] = [
  WHOLE,
  MIDDLE,
  { from: 0, to: 0.4 },
  { from: 0.35, to: 0.8 },
  { from: 0.6, to: 1.03 },
  { from: -0.03, to: 0.5, spareAbove: 1 },
  { from: 0.1, to: 0.9, spareAbove: 0 },
  { from: 0, to: 1.04 },
  { from: -0.05, to: 1.05 },
  { from: 0, to: 0.4, keep: 'left' },
  { from: 0.6, to: 1.03, keep: 'right' },
];
const cases = SIZES.flatMap(([w, h]) => SHAPES.flatMap((aspect) => CROPS.map((crop) => ({ w, h, aspect, crop }))));

describe('placeCrop: where a Page lies on a phone', () => {
  it.each(cases)('$w×$h, a Page of $aspect, $crop: the whole Crop shows, in its shape', ({ w, h, aspect, crop }) => {
    const at = placeCrop(crop, aspect, { w, h });
    expect(at.x + crop.from * at.w).toBeGreaterThanOrEqual(-1.5);
    expect(at.x + crop.to * at.w).toBeLessThanOrEqual(w + 1.5);
    expect(Math.abs(at.w / aspect - at.h)).toBeLessThan(2);
    // never cut above or below, and no larger than that or the Crop allows
    expect(at.h).toBeLessThanOrEqual(h + 1);
    expect(at.h >= h - 1 || (crop.to - crop.from) * at.w >= w - 1.5).toBe(true);
  });

  it('spare height goes above as the Crop says, half without it', () => {
    const above = (spareAbove?: number) => placeCrop({ ...WHOLE, spareAbove }, 1, { w: 400, h: 800 }).y;
    expect([above(), above(0), above(0.25), above(1)]).toEqual([200, 0, 100, 400]);
  });

  it('a screen wider than the Crop shows more of the Page beside it, on the side it does not keep', () => {
    const left = (crop: Crop) => placeCrop(crop, 1, { w: 400, h: 800 }).x + 0; // no -0
    expect(left({ from: 0.4, to: 0.6 })).toBe(-200); // the middle half
    expect(left({ from: 0.4, to: 0.6, keep: 'left' })).toBe(-320);
    expect(left({ from: 0.4, to: 0.6, keep: 'right' })).toBe(-80);
    expect(left({ from: 0, to: 0.2 })).toBe(0); // nothing past the Page's edge
  });

  it('a screen wider than the whole Page has it in the middle, or at the spine', () => {
    const x = (crop: Crop) => placeCrop(crop, 0.5, { w: 800, h: 400 }).x + 0; // no -0
    expect([x(WHOLE), x({ ...WHOLE, keep: 'left' }), x({ ...WHOLE, keep: 'right' })]).toEqual([300, 0, 600]);
  });
});

describe('placeCrop: a column of words', () => {
  /** The room beside the words and past the limit, as shares of the screen's width. */
  const room = (crop: Crop, aspect: number, [w, h]: readonly [number, number]) => {
    const at = placeCrop(crop, aspect, { w, h });
    const { from, to, limit = 1 } = crop.column!;
    return { left: (at.x + from * at.w) / w, right: (w - at.x - to * at.w) / w, limit: (at.x + limit * at.w) / w, at };
  };
  const PX = 1 / 320;

  it.each(
    UPRIGHT.flatMap((size) =>
      SHAPES.flatMap((aspect) =>
        [
          { from: 0.12, to: 0.88 },
          { from: 0.2, to: 0.6 },
          { from: 0.45, to: 0.85 }, // the Page ends soon after it
          { from: 0.3, to: 0.55, limit: 0.632 }, // and here the next column begins
        ].map((column) => ({ size, aspect, column })),
      ),
    ),
  )('$size, a Page of $aspect, $column: starts at the one margin, and nothing past its limit shows', (c) => {
    const { left, right, limit } = room({ ...WHOLE, column: c.column }, c.aspect, c.size);
    expect(Math.abs(left - COLUMN_MARGIN)).toBeLessThan(2 * PX);
    expect(right).toBeGreaterThan(0);
    if (c.column.limit) expect(limit).toBeGreaterThanOrEqual(1 - 2 * PX);
  });

  it('has no less room to its right, unless the Page ends there', () => {
    expect(room({ ...WHOLE, column: { from: 0.12, to: 0.88 } }, 0.79, [402, 714]).right).toBeCloseTo(COLUMN_MARGIN, 2);
    const { right, at } = room({ ...WHOLE, column: { from: 0.12, to: 0.95 } }, 0.79, [402, 714]);
    expect(right).toBeLessThan(COLUMN_MARGIN);
    expect(at.x + at.w).toBeGreaterThanOrEqual(401); // and no stripe beside the Page
  });

  it.each([{ to: 0.9 }, { to: 0.4, limit: 0.5 }])(
    'close to the Page’s own left edge has less room, with no stripe beside the Page and nothing past its limit: $to',
    (end) => {
      const { left, limit, at } = room({ ...WHOLE, column: { from: 0.02, ...end } }, 0.79, [402, 714]);
      expect([at.x + 0, left < COLUMN_MARGIN]).toEqual([0, true]);
      expect(limit).toBeGreaterThanOrEqual(1 - PX);
    },
  );

  it('a Page drawn larger for it is cut above and below as the Crop shares out spare height', () => {
    const y = (spareAbove: number) => {
      const { at } = room({ ...WHOLE, spareAbove, column: { from: 0.45, to: 0.85 } }, 0.79, [402, 714]);
      return [at.y + 0, at.y + at.h];
    };
    expect(y(0)[0]).toBe(0);
    expect(y(0)[1]).toBeGreaterThan(714);
    expect(y(1)[0]).toBeLessThan(0);
    expect(y(1)[1]).toBe(714);
  });

  it('on a nearly square screen the Crop shows as any other, so no word is cut', () => {
    const crop: Crop = { from: 0.4, to: 1 };
    const square = { w: 480, h: 520 };
    expect(placeCrop({ ...crop, column: { from: 0.45, to: 0.85 } }, 0.79, square)).toEqual(
      placeCrop(crop, 0.79, square),
    );
  });
});

describe('stripsAt: the colour beside a Page', () => {
  const colours = { top: '#111111', bottom: '#222222', left: '#333333', right: '#444444' };

  it.each(cases)('$w×$h, a Page of $aspect, $crop: strips cover all that is bare, and only that much solid', (c) => {
    const page = placeCrop(c.crop, c.aspect, c);
    const bare = {
      bottom: page.y,
      top: c.h - page.y - page.h,
      right: page.x,
      left: c.w - page.x - page.w,
    };
    const strips = stripsAt(page, c, colours);
    for (const [to, px] of Object.entries(bare)) {
      const strip = strips.find((s) => s.to === to);
      if (px < 1) expect(strip).toBeUndefined();
      else {
        const long = to === 'top' || to === 'bottom' ? strip!.r.h : strip!.r.w;
        expect(strip!.solid * long).toBeCloseTo(px);
        expect(long).toBeGreaterThan(px); // it fades over the picture
      }
    }
  });

  it('takes the colour of the edge it lies at, and fades to nothing', () => {
    const strips = stripsAt({ x: 100, y: 50, w: 200, h: 300 }, { w: 400, h: 400 }, colours);
    expect(strips.map((s) => [s.to, s.colour])).toEqual([
      ['bottom', '#111111'],
      ['top', '#222222'],
      ['right', '#333333'],
      ['left', '#444444'],
    ]);
    const fade = fadeOf(strips[0]!);
    expect(fade[0]).toEqual([strips[0]!.solid, '#111111ff']);
    expect(fade.at(-1)).toEqual([1, '#11111100']);
  });

  it('gives a canvas no stop past 0 and 1, whatever the strip: it refuses one a rounding error away', () => {
    for (let bare = 1; bare < 600; bare++)
      for (const strip of stripsAt({ x: 0, y: bare, w: 390, h: 844 - bare }, { w: 390, h: 844 }, colours))
        for (const [at] of fadeOf(strip)) expect(at >= 0 && at <= 1, `${bare} px bare: ${at}`).toBe(true);
  });
});

describe('phoneBook: what a phone turns', () => {
  const two: Crop[] = [
    { from: 0, to: 0.5 },
    { from: 0.5, to: 1 },
  ];
  const book = (aspect: number) => ({ aspect, crops: [undefined, two, [MIDDLE], undefined] });

  it.each(UPRIGHT)('upright, %i×%i: a Crop at a time, a Page without one whole', (w, h) => {
    const { spread, stops } = phoneBook(book(1.27), { w, h });
    expect(spread).toBe(false);
    expect(stops.map(({ page, part, parts }) => [page, part, parts])).toEqual([
      [0, 0, 1],
      [1, 0, 2],
      [1, 1, 2],
      [2, 0, 1],
      [3, 0, 1],
    ]);
    expect(stops[4]!.crop).toEqual(WHOLE);
  });

  it.each([
    ['two Pages of an upright Book, together at the spine', 0.79, 422],
    ['one Page of a wide one, in the middle', 1.27, 844],
  ])('sideways, at 844×390, whole Pages fit the height: %s', (_, aspect, w) => {
    const { stops } = phoneBook(book(aspect), { w: 844, h: 390 });
    const [right, left] = [stops[1]!, stops[2]!].map((stop) => placeCrop(stop.crop, aspect, { w, h: 390 }));
    for (const at of [left!, right!]) {
      expect([at.y, at.h]).toEqual([0, 390]);
      expect([at.x >= 0, at.x + at.w <= w]).toEqual([true, true]);
    }
    // Page 1 is the left one of its Spread: it ends where Page 2 starts
    if (w === 422) expect([right!.x + right!.w, left!.x + 0]).toEqual([w, 0]);
    else expect(Math.abs(2 * left!.x + left!.w - w)).toBeLessThanOrEqual(1);
  });

  it('sideways: a landscape Book a whole Page at a time, an upright one a Spread, its Pages at the spine', () => {
    const wide = phoneBook(book(1.27), { w: 844, h: 390 });
    expect([wide.spread, wide.stops.map((l) => l.page), wide.stops[1]!.crop]).toEqual([false, [0, 1, 2, 3], WHOLE]);
    const tall = phoneBook(book(0.79), { w: 844, h: 390 });
    expect([tall.spread, tall.stops.map((l) => l.crop.keep)]).toEqual([true, ['left', 'right', 'left', 'right']]);
  });

  describe('Crops marked to skip (#512)', () => {
    const skip: Crop = { ...MIDDLE, skip: true };
    const upright = { w: 390, h: 844 };
    const sideways = { w: 844, h: 390 };
    const seen = (aspect: number, crops: (Crop[] | undefined)[], screen: { w: number; h: number }) =>
      phoneBook({ aspect, crops: [undefined, ...crops] }, screen).stops.map(({ page, part, parts }) => [
        page,
        part,
        parts,
      ]);

    it('upright: a Page whose every Crop is marked is left out, and one marked Crop of two leaves the other', () => {
      const half = { ...two[1]!, skip: true as const };
      const crops = [[skip], undefined, [two[0]!, half], [{ ...two[0]!, skip: true as const }, two[1]!], [skip, skip]];
      expect(seen(1.27, crops, upright)).toEqual([
        [0, 0, 1],
        [2, 0, 1],
        [3, 0, 1],
        [4, 1, 1], // its place in the store, where its colours are
      ]);
    });

    it('sideways: a printed Spread stays whole while either of its Pages shows', () => {
      const crops = [undefined, [skip], [skip], [skip], [skip], undefined];
      expect(seen(0.79, crops, sideways).map(([page]) => page)).toEqual([0, 1, 2, 5, 6]);
    });

    it('sideways: a wide Page is on the phone while any of its Crops is, whole', () => {
      const crops = [[skip], [skip, two[1]!], [skip, skip], undefined];
      expect(seen(1.27, crops, sideways)).toEqual([
        [0, 0, 1],
        [2, 0, 1],
        [4, 0, 1],
      ]);
    });
  });
});
