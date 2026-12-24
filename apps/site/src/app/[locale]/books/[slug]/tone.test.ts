import { contrast } from '@books/books';
import { expect, test } from 'vitest';
import { endCardColours, FALLBACK_TONE } from './tone';

// light, dark, middle and saturated colours, as the seed could take them from a Cover
const colours = ['#ffffff', '#ead9a0', '#d4e8dc', '#767676', '#000000', '#185888', '#ec5a1c', '#ff0000', '#00ff00'];
const covers = [...colours, '#0000ff', '#ffff00'].flatMap((tone) =>
  [undefined, ...colours].map((band) => ({ tone, band })),
);

test.each(covers)(
  'tone $tone, spine band $band: the text is at least 4.5:1, the button 3:1 and its label 4.5:1 in every state',
  ({ tone, band }) => {
    const c = endCardColours(tone, band);
    expect(contrast(c['--end-ink'], tone)).toBeGreaterThanOrEqual(4.5);
    for (const state of ['--end-button', '--end-button-hover', '--end-button-press'] as const) {
      expect(contrast(c[state], tone), state).toBeGreaterThanOrEqual(3);
      expect(contrast(c['--end-button-label'], c[state]), `label, ${state}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(c['--end-board']).toBe(tone); // the Cover's exact colour
    if (band) expect(c['--end-spine']).toBe(band);
  },
);

test('a Book without a tone gets the neutral warm grey', () => {
  expect(endCardColours(undefined)).toEqual(endCardColours(FALLBACK_TONE));
});
