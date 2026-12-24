import { afterEach, expect, it, vi } from 'vitest';
import { scrollsText } from '../src/core/wheel';

afterEach(() => vi.unstubAllGlobals());

/** Something in a `[data-scrolls]` box `height` px of text tall, 100 px of it showing. */
const inBox = (height: number, overflowY = 'auto') => {
  vi.stubGlobal('getComputedStyle', () => ({ overflowY }));
  const box = { scrollHeight: height, clientHeight: 100 };
  return { closest: (s: string) => (s === '[data-scrolls]' ? box : null) } as unknown as EventTarget;
};

it('text scrolls by itself only in a scroll box with more in it than shows (#439)', () => {
  expect(scrollsText(inBox(300))).toBe(true);
  expect(scrollsText(inBox(100))).toBe(false);
  expect(scrollsText(inBox(300, 'visible'))).toBe(false); // at a usual size nothing of the End card scrolls
  expect(scrollsText({ closest: () => null } as unknown as EventTarget)).toBe(false);
  expect(scrollsText({} as EventTarget)).toBe(false); // the window or the document
  expect(scrollsText(null)).toBe(false);
});
