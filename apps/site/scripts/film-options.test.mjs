import { expect, it } from 'vitest';
import { filmFolder, line, options } from './film-options.mjs';

it('films this checkout once, or a commit as often as asked', () => {
  expect(options([])).toEqual({ commit: undefined, runs: 1, keep: false });
  expect(options(['abc123', '--runs', '3', '--keep-films'])).toEqual({ commit: 'abc123', runs: 3, keep: true });
  expect(() => options(['--runs', '0'])).toThrow('--runs takes a number');
  expect(() => options(['a', 'b'])).toThrow('one commit');
});

it('saves in the store, and never inside the repo', () => {
  const now = new Date('2026-12-26T17:00:00Z');
  expect(filmFolder('/home/private', ['/home/books'], 'abc', now)).toBe('/home/private/films/2026-12-26T17-00-00-abc');
  expect(filmFolder('/home/books-private', ['/home/books'], 'abc', now)).toMatch(/^\/home\/books-private\//);
  for (const store of ['/home/books', '/home/books/features/books/.store', '/trees/a/.store'])
    expect(() => filmFolder(store, ['/home/books', '/trees/a'], 'abc')).toThrow('inside the repo');
});

it('says what stands out, where and how large', () => {
  expect(line({ motion: 'closing', kind: 'shade', frame: 189, part: 0.252 })).toBe(
    'closing: an area turns darker or lighter than before and after, 25.2% of the screen (frame 189)',
  );
  expect(line({ motion: 'open', kind: 'pink top', frame: 100 })).toBe(
    "open: the site's pink above the Page (frame 100)",
  );
});
