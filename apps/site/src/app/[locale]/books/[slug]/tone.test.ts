import { expect, test } from 'vitest';
import { endCardColours, FALLBACK_TONE } from './tone';

test('a Book gives its End card one colour, the Board’s: the Cover’s exact tone (#208, #458)', () => {
  expect(endCardColours('#185888')).toEqual({ '--end-board': '#185888' });
});

test('a Book without a tone gets the neutral warm grey', () => {
  expect(endCardColours(undefined)).toEqual({ '--end-board': FALLBACK_TONE });
});
