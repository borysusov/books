import { describe, expect, it } from 'vitest';
import { shelfWalk } from './shelf-walk.mjs';

// `pnpm frames:check` (#341): the Shelf walk the Switch cube and the settled-face measurements both take. Given the
// number of Books on the Shelf, it yields ArrowDown n−1 times (first Book to the last), then ArrowUp n−1 times
// (back to the first), each key with the Book it is pressed at and the Book it Switches to (`at → to`, 1-based).

describe('shelfWalk', () => {
  it('goes ArrowDown n−1 times, then ArrowUp n−1 times, each with its at → to pair', () => {
    expect([...shelfWalk(3)]).toEqual([
      { key: 'ArrowDown', at: 1, to: 2 },
      { key: 'ArrowDown', at: 2, to: 3 },
      { key: 'ArrowUp', at: 3, to: 2 },
      { key: 'ArrowUp', at: 2, to: 1 },
    ]);
  });

  it('walks every neighbouring pair of a longer Shelf both ways', () => {
    const steps = [...shelfWalk(5)];
    expect(steps.map((s) => s.key)).toEqual([...Array(4).fill('ArrowDown'), ...Array(4).fill('ArrowUp')]);
    expect(steps.map((s) => `${s.at}→${s.to}`)).toEqual(['1→2', '2→3', '3→4', '4→5', '5→4', '4→3', '3→2', '2→1']);
  });

  it('has nowhere to go with one Book', () => {
    expect([...shelfWalk(1)]).toEqual([]);
  });
});
