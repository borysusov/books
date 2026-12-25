import { describe, expect, it } from 'vitest';
import { fadeOf, MIDDLE, phoneBook, placeCrop, stripsAt, WHOLE, type Crop } from '../src/core/crop';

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
});
