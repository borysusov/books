import { expect, test } from 'vitest';
import { contrast, endCardColours, FALLBACK_TONE } from './tone';

// light, dark and saturated tones, as the seed could take them from a Cover, and the placeholder Books' tones
const tones = ['#ffffff', '#ead9a0', '#e8d898', '#000000', '#185888', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#b83828'];

test.each(tones)('tone %s: heading, text and note on the endpaper and the button label on the deep tone are at least 4.5:1', (tone) => {
  const c = endCardColours(tone);
  expect(contrast(c['--end-ink'], c['--end-paper'])).toBeGreaterThanOrEqual(4.5);
  expect(contrast(c['--end-secondary'], c['--end-paper'])).toBeGreaterThanOrEqual(4.5);
  expect(contrast('#ffffff', c['--primary'])).toBeGreaterThanOrEqual(4.5);
});

test('the board and the button are the tone deepened, the endpaper the tone softened toward warm paper', () => {
  const c = endCardColours('#185888');
  expect(c['--primary']).toBe(c['--end-board']);
  expect(contrast(c['--end-board'], '#ffffff')).toBeGreaterThan(contrast('#185888', '#ffffff')); // darker than the tone
  expect(contrast(c['--end-paper'], '#ffffff')).toBeGreaterThan(1.05); // tinted, not white
  expect(contrast(c['--end-paper'], '#ffffff')).toBeLessThan(2); // but light
  expect(c['--end-paper']).not.toBe(endCardColours('#b83828')['--end-paper']); // it keeps the tone
});

test('a Book without a tone gets the neutral warm grey', () => {
  expect(endCardColours(undefined)).toEqual(endCardColours(FALLBACK_TONE));
});

test('contrast is the WCAG ratio', () => {
  expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
  expect(contrast('#6e6e73', '#ffffff')).toBeCloseTo(5.07, 1);
});
