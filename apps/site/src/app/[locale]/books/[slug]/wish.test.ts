import { expect, test, vi } from 'vitest';
import { wishedTurn } from './wish';

test('the last Turn asked for waits for the viewer, is made once, and a Switch on drops it', () => {
  const wish = wishedTurn();
  wish.ask(1);
  wish.ask(-1);
  expect(wish.waits()).toBe(true);
  expect([wish.take(), wish.take()]).toEqual([-1, 0]);
  wish.ask(1);
  wish.drop();
  expect(wish.waits()).toBe(false);
  const act = vi.fn();
  wish.onAsk(act);
  wish.ask(1);
  expect(act).toHaveBeenCalledOnce();
});
