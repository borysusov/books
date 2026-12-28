import { afterEach, describe, expect, it, vi } from 'vitest';
import { stopPlace, type PhonePages } from './phone';
import { barsOf, glassBars } from './safari-bars';

const BARS = { top: 62, bottom: 98 };
const GLASS = { w: 402, h: 874 };
const book: PhonePages = { aspect: 0.8, pages: [], crops: [] };
const stop = (wordsAt?: [number, number]) => ({ page: 1, part: 0, parts: 1, crop: { from: 0.2, to: 0.7, wordsAt } });

describe("Safari's bars on the glass", () => {
  it('are told apart by the window with the small bottom bar', () => {
    expect(barsOf(874, 714, 754)).toEqual(BARS); // iPhone 18 Pro, Safari 27.0
  });
  it('are none where the window is the whole glass', () => {
    expect(barsOf(874, 874, 874)).toEqual({ top: 0, bottom: 0 });
  });

  describe('as the page measures them', () => {
    const SAFARI =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
    const NONE = { top: 0, bottom: 0 };
    const phone = ({ w = 402, h = 714, agent = SAFARI, webkit = true, scale = 1 } = {}) => {
      const upright = w < h;
      vi.stubGlobal('window', { visualViewport: { scale } });
      vi.stubGlobal('CSS', { supports: () => webkit });
      vi.stubGlobal('navigator', { userAgent: agent });
      vi.stubGlobal('innerWidth', w / scale);
      vi.stubGlobal('innerHeight', h / scale);
      vi.stubGlobal('screen', upright ? { width: 402, height: 874 } : { width: 874, height: 402 });
      const probe = { style: {}, offsetHeight: 754, remove: () => {} };
      vi.stubGlobal('document', { createElement: () => probe, documentElement: { append: () => {} } });
      return glassBars();
    };
    afterEach(() => vi.unstubAllGlobals());

    it('Safari on an upright iPhone has them, and keeps them while zoomed in', () => {
      expect(phone()).toEqual(BARS);
      expect(phone({ scale: 2 })).toEqual(BARS);
    });
    it('they follow the bottom bar as it gets smaller', () => {
      expect(phone({ h: 754 })).toEqual({ top: 62, bottom: 58 });
    });
    it.each([
      ['a phone on its side', { w: 874, h: 340 }],
      ['Android', { webkit: false }],
      ['Chrome on an iPhone', { agent: SAFARI.replace('Version/27.0', 'CriOS/143.0') }],
      ['Edge on an iPhone', { agent: SAFARI.replace('Version/27.0', 'Version/27.0 EdgiOS/143.0') }],
      ["an app's own browser", { agent: SAFARI.replace('Version/27.0 ', '').replace(' Safari/604.1', '') }],
    ])('%s has none', (_, as) => {
      expect(phone(as)).toEqual(NONE);
    });
  });
});

describe('a Page on the whole glass', () => {
  it('fills it, under the bars too', () => {
    expect(stopPlace(book, stop(), GLASS, BARS)).toMatchObject({ y: 0, h: 874 });
  });
  it('keeps its size where its words are clear of the bars and the back button', () => {
    expect(stopPlace(book, stop([0.2, 0.8]), GLASS, BARS)).toMatchObject({ y: 0, h: 874 });
  });
  it.each<[number, number]>([
    [0.05, 0.4],
    [0.5, 0.95],
    [0.07, 0.93],
  ])('is lower or smaller where they are not: %d to %d', (first, last) => {
    const { x, y, w, h } = stopPlace(book, stop([first, last]), GLASS, BARS);
    expect(y + first * h).toBeGreaterThanOrEqual(62 + 48 + 12);
    expect(y + last * h).toBeLessThanOrEqual(874 - 98);
    expect(x).toBeLessThanOrEqual(0);
    expect(x + w).toBeGreaterThanOrEqual(402);
  });
  it.each<[number, number]>([
    [0.05, 0.4],
    [0.07, 0.93],
  ])('its column of words starts at the one margin too, lower or smaller: %d to %d (#512)', (first, last) => {
    const column = { from: 0.2, to: 0.85 };
    const at = { ...stop([first, last]), crop: { from: 0, to: 1, wordsAt: [first, last] as [number, number], column } };
    const { x, y, w, h } = stopPlace(book, at, GLASS, BARS);
    expect(Math.abs(x + column.from * w - 48)).toBeLessThanOrEqual(1);
    expect(y + first * h).toBeGreaterThanOrEqual(62 + 48 + 12);
    expect(y + last * h).toBeLessThanOrEqual(874 - 98);
  });
  it('on a short window without bars has its words clear of the back button, evenly between the sides', () => {
    const column = { from: 0.2, to: 0.64 };
    const at = { ...stop(), crop: { from: 0.1, to: 0.7, wordsAt: [0.15, 0.4] as [number, number], column } };
    const { x, y, w, h } = stopPlace(book, at, { w: 375, h: 553 }, { top: 0, bottom: 0 });
    expect(y + 0.15 * h).toBeGreaterThanOrEqual(48 + 12);
    // 18 px words on 402 are 16.8 on 375, and as far from both sides
    expect(x + 0.2 * w).toBeCloseTo((48 / 402) * 375, 0);
    expect(375 - (x + 0.64 * w)).toBeCloseTo((48 / 402) * 375, 0);
  });
});
