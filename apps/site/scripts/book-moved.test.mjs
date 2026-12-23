import { describe, expect, it } from 'vitest';
import { bookMoved } from './book-moved.mjs';

// `pnpm frames:check`'s "Book moved" (#413): `bookMoved(a, b, background, area)` finds the Book in two screenshots, each
// `{ data, width }` in RGBA, as the box of what differs from the page's `background` inside `area` (left, top, right,
// bottom, in px), and says how many px that box moved. It throws where it cannot tell, rather than say 0.

const PINK = [255, 216, 220];
const WHITE = [255, 255, 255];
const GREEN = [40, 90, 60];
const AREA = [4, 4, 36, 26];

/** A 40×30 screenshot: a Book of `colour` on `background`, its left top corner at (x, y), and a Book dot at the right. */
function shot(background, { x = 10, y = 8, w = 20, h = 12, colour = GREEN } = {}) {
  const [width, height] = [40, 30];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let py = 0; py < height; py++)
    for (let px = 0; px < width; px++) {
      const book = px >= x && px < x + w && py >= y && py < y + h;
      const dot = px >= 38 && py >= 14 && py < 16;
      data.set([...(book ? colour : dot ? [29, 29, 31] : background), 255], (py * width + px) * 4);
    }
  return { data, width };
}

for (const [name, background] of Object.entries({ pink: PINK, white: WHITE, 'dark green': [20, 60, 40] })) {
  const colour = name === 'dark green' ? PINK : GREEN;
  const at = (book) => shot(background, { colour, ...book });
  const moved = (book) => bookMoved(at(), at(book), background, AREA);

  describe(`the px a Book moved, on ${name}`, () => {
    it('is 0 for a Book that stands still', () => expect(moved({})).toBe(0));
    it('is 1 for a Book 1 px to the right', () => expect(moved({ x: 11 })).toBe(1));
    it('is 1 for a Book 1 px to the left', () => expect(moved({ x: 9 })).toBe(1));
    it('is 1 for a Book 1 px lower', () => expect(moved({ y: 9 })).toBe(1));
    it('is 1 for a Book 1 px higher', () => expect(moved({ y: 7 })).toBe(1));
    it('is 7 for a Book that jumps up past the edge of the area', () => expect(moved({ y: 1 })).toBe(7));
    it('is 1 for a Book whose top edge alone moves', () => expect(moved({ y: 7, h: 13 })).toBe(1));
    it('is 1 for a Book whose right edge alone moves', () => expect(moved({ w: 21 })).toBe(1));
  });
}

describe('a Book it cannot find is an error, never 0 px', () => {
  it('when the background is not the one on the screen, so all of it looks like the Book', () => {
    expect(() => bookMoved(shot(PINK), shot(PINK), WHITE, AREA)).toThrow(/edge/);
  });

  it('when there is only background', () => {
    const empty = shot(PINK, { w: 0 });
    expect(() => bookMoved(empty, empty, PINK, AREA)).toThrow(/no Book/);
  });

  it('when the Book is there in one of the two only', () => {
    expect(() => bookMoved(shot(PINK), shot(PINK, { w: 0 }), PINK, AREA)).toThrow(/no Book/);
  });
});

it('runs from its own source, as frames:check sends it to the browser', () => {
  const sent = new Function(`return ${bookMoved.toString()}`)();
  expect(sent(shot(PINK), shot(PINK, { x: 11 }), PINK, AREA)).toBe(1);
});
