import { expect, it } from 'vitest';
import { shelfWalk } from './shelf-walk.mjs';

const walk = (count) => [...shelfWalk(count)].map(({ key, at, to }) => `${key} ${at}→${to}`);

it('goes round the Shelf and back: every neighbouring pair both ways, the last and first Book too (#406, #413)', () => {
  expect(walk(3)).toEqual([
    'ArrowDown 1→2',
    'ArrowDown 2→3',
    'ArrowDown 3→1',
    'ArrowUp 1→3',
    'ArrowUp 3→2',
    'ArrowUp 2→1',
  ]);
});
