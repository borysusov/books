import { expect, test } from 'vitest';
import { boardColours, FALLBACK_TONE } from './tone';

test('the Board has the Cover’s exact colour on the left and the Back cover’s on the right (#208, #468)', () => {
  expect(boardColours({ tone: '#185888', backTone: '#783868' })).toEqual({ left: '#185888', right: '#783868' });
});

test('without a Back cover’s colour the Board has one: the Cover’s, or the neutral warm grey', () => {
  expect(boardColours({ tone: '#185888' })).toEqual({ left: '#185888', right: '#185888' });
  expect(boardColours({})).toEqual({ left: FALLBACK_TONE, right: FALLBACK_TONE });
});
