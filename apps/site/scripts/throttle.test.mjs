import { expect, it } from 'vitest';
import { arrival, link } from './throttle.mjs';

it('a chunk arrives after its time on the link and half the round trip; the next one queues behind it (#384)', () => {
  const l = link(8); // 1000 bytes a ms
  expect(arrival(l, 0, 10_000, 100)).toBe(10 + 50);
  // sent at once, it waits for the link
  expect(arrival(l, 0, 10_000, 100)).toBe(20 + 50);
  // sent once the link is idle again, only its own time
  expect(arrival(l, 100, 1000, 100)).toBe(101 + 50);
});
