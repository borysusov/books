import { afterEach, expect, it, vi } from 'vitest';
import { guessBox } from './shelf-preload';

afterEach(() => void vi.unstubAllGlobals());

it.each([
  ['a phone', 390, 844, { w: 382, h: 756 }],
  ['a phone on its side', 844, 390, { w: 748, h: 346 }],
  ['a small window, wide and short', 512, 320, { w: 504, h: 232 }],
  ['a desktop', 1280, 800, { w: 1228, h: 629 }],
])('guesses the Book’s box beside the controls: %s (#437)', (_, innerWidth, innerHeight, box) => {
  vi.stubGlobal('innerWidth', innerWidth);
  vi.stubGlobal('innerHeight', innerHeight);
  const queries: Record<string, boolean> = {
    '(width >= 34rem) and (max-height: 499.98px)': innerWidth >= 544 && innerHeight < 500,
    '(width < 40rem), (max-height: 499.98px)': innerWidth < 640 || innerHeight < 500,
  };
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: queries[q] }));
  // a closed Book has the whole screen (#426)
  expect(guessBox()).toEqual({ ...box, room: { x: 0, y: 0, w: innerWidth, h: innerHeight } });
});
