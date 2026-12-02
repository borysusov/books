import { fitPage } from '@books/page-curl/frame';
import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ScreenBook } from './BookScreen';
import { copyUrl } from './face';

// a 3:4 Page cut at long side 1024 / 2048 / 4096
const copies: ImageVariant[] = [1024, 2048, 4096].map((h) => ({ w: (h * 3) / 4, h, url: `p-${h}.webp` }));
const book = { aspect: 0.75, pages: [copies, copies] } as ScreenBook;

beforeEach(() => {
  vi.stubGlobal('window', { devicePixelRatio: 1 });
  vi.stubGlobal('screen', { width: 1280, height: 800 });
});
afterEach(() => vi.unstubAllGlobals());

const boxes: [number, number, boolean][] = [
  [390.6, 700.4, false],
  [768.9, 2000, false],
  [1280, 700.5, true],
  [1300.7, 1366.2, true],
  [2000, 1024.6, true],
];

test.each(boxes)('in %s×%s (Spread %s) the face loads the copy the curl loads', (w, h, spread) => {
  expect(copyUrl(book, 1, spread, { w, h })).toBe(pickForDevice(copies, fitPage(0.75, { w, h }, spread).pageLong).url);
});

test('at a copy edge the face rounds down as the curl does (a 1024.x px Page loads the 1024 copy)', () => {
  expect(copyUrl(book, 1, false, { w: 768.9, h: 2000 })).toBe('p-1024.webp');
  expect(copyUrl(book, 1, true, { w: 2000, h: 1024.6 })).toBe('p-1024.webp');
});
