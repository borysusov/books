import { beforeEach, expect, test, vi } from 'vitest';

// in memory for the tab only: each test gets a fresh copy of the module, as a fresh visit does
let memory: typeof import('./position-memory');
beforeEach(async () => {
  vi.resetModules();
  memory = await import('./position-memory');
});

test('each Book reopens on the Page it was left at, until the Shelf shows', () => {
  memory.rememberPage('book-a', 4);
  memory.rememberPage('book-b', 2);
  expect([memory.pageOf('book-a'), memory.pageOf('book-b'), memory.pageOf('book-c')]).toEqual([4, 2, 0]);
  memory.showShelf();
  expect([memory.pageOf('book-a'), memory.pageOf('book-b')]).toEqual([0, 0]);
});

test('a Book comes by an Opening once the Shelf has shown, not on a visit by its address, nor when it is open already', () => {
  expect([memory.shelfSeen(), memory.openedFromShelf('book-a')]).toEqual([false, false]);
  memory.showShelf();
  expect([memory.shelfSeen(), memory.openedFromShelf('book-a')]).toEqual([true, true]);
  memory.rememberPage('book-a', 1); // a phone's window grew
  expect(memory.openedFromShelf('book-a')).toBe(false);
});
