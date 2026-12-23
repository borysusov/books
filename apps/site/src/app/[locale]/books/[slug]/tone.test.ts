import { contrast } from '@books/books';
import { expect, test } from 'vitest';
import { endCardColours, FALLBACK_TONE } from './tone';

// light, dark and saturated tones, as the seed could take them from a Cover
const tones = ['#ffffff', '#ead9a0', '#d4e8dc', '#000000', '#185888', '#ff0000', '#00ff00', '#0000ff', '#ffff00'];

test.each(tones)(
  "tone %s: the label's text and the button's are at least 4.5:1, its line shows, the Board is the Cover's exact colour",
  (tone) => {
    const c = endCardColours(tone);
    expect(contrast(c['--end-ink'], c['--end-paper'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', c['--primary'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c['--end-line'], c['--end-paper'])).toBeGreaterThanOrEqual(1.5);
    expect(c['--end-board']).toBe(tone);
  },
);

test("the pattern has the Cover's leaf and dot colours, or ones made from the tone", () => {
  const pattern = (...of: Parameters<typeof endCardColours>) =>
    decodeURIComponent(endCardColours(...of)['--end-pattern']);
  expect(pattern('#185888', { leaf: '#5286a8', dot: '#ffd166' })).toMatch(/fill='#5286a8'.*fill='#ffd166'/);
  const [, leaf, dot] = /fill='(#\w{6})'.*fill='(#\w{6})'/.exec(pattern('#185888'))!;
  for (const colour of [leaf!, dot!]) expect(contrast(colour, '#185888')).toBeGreaterThan(1.3);
});

test('a Book without a tone gets the neutral warm grey', () => {
  expect(endCardColours(undefined)).toEqual(endCardColours(FALLBACK_TONE));
});
