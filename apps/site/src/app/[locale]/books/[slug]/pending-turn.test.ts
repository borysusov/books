import { expect, test, vi } from 'vitest';
import { turnSwipe, wheelStep } from '@books/page-curl/wheel';
import { pendingTurn } from './pending-turn';

test('the last Turn asked for waits for the viewer, is made once, and a Switch on drops it', () => {
  const wish = pendingTurn();
  wish.request(1);
  wish.request(-1);
  expect(wish.waits()).toBe(true);
  expect([wish.consume(), wish.consume()]).toEqual([-1, 0]);
  wish.request(1);
  wish.cancel();
  expect(wish.waits()).toBe(false);
  const act = vi.fn();
  wish.onRequest(act);
  wish.request(1);
  expect(act).toHaveBeenCalledOnce();
});

test('a sideways swipe while the cube stands in asks for one Turn, and its momentum Turns nothing in the viewer that comes', () => {
  const swipe = [1, 4, 9, 13, 14, 12, 9, 7];
  const momentum = Array.from({ length: 60 }, (_, i) => 12 * 0.95 ** i); // 228 px, where 40 Turn a Page
  let t = 0;
  for (const dir of [1, -1] as const) {
    t += 1000;
    const wish = pendingTurn();
    for (const d of swipe) wish.swipe(dir * d, (t += 16));
    expect(wish.consume()).toBe(dir);
    for (const d of momentum.slice(0, 10)) wish.swipe(dir * d, (t += 16));
    expect(wish.waits()).toBe(false);
    // the viewer's own listener has the rest (`TurnController.wheel`)
    const steps = momentum.slice(10).map((d) => wheelStep(turnSwipe, dir * d, (t += 16), 40));
    expect(steps.filter(Boolean)).toEqual([]);
  }
});

test('a swipe begun on the cube and ended on the viewer Turns once', () => {
  const wish = pendingTurn();
  for (const [i, d] of [5, 10, 15].entries()) wish.swipe(d, 10_000 + i * 16);
  expect(wish.waits()).toBe(false);
  const steps = [15, 10, 5].map((d, i) => wheelStep(turnSwipe, d, 10_048 + i * 16, 40));
  expect(steps).toEqual([1, 0, 0]);
});
