import { beforeEach, describe, expect, test, vi } from 'vitest';

// Position memory is in memory for the tab only: each test gets a fresh copy of the module, as a fresh visit does
type PositionMemory = typeof import('./position-memory');
let pm: PositionMemory;
beforeEach(async () => {
  vi.resetModules();
  pm = await import('./position-memory');
});

describe('the Page each Book reopens on', () => {
  test('a Book reopens on its Page after a Switch away and back; a fresh visit starts at the Cover', async () => {
    // a fresh visit: every Book on its Cover (0 = the Cover)
    expect(pm.pageOf('book-a')).toBe(0);
    expect(pm.pageOf('book-b')).toBe(0);

    // the Visitor Turns Book A to Pages shown 4, Switches to Book B, Turns it, and Switches back
    pm.rememberPage('book-a', 4);
    pm.rememberPage('book-b', 2);
    expect(pm.pageOf('book-a')).toBe(4);
    expect(pm.pageOf('book-b')).toBe(2);

    // a new visit (a reload, a new tab) forgets them: the memory is never stored
    vi.resetModules();
    const fresh: PositionMemory = await import('./position-memory');
    expect(fresh.pageOf('book-a')).toBe(0);
    expect(fresh.pageOf('book-b')).toBe(0);
  });
});

describe('when the Shelf shows', () => {
  test('every Book goes back to its Cover and every Book screen back to its URL’s Book', () => {
    const viewerA = vi.fn();
    const viewerA2 = vi.fn();
    const viewerB = vi.fn();
    const screen1 = vi.fn();
    const screen2 = vi.fn();
    // viewers and Book screens register during render, so each render registers again
    pm.registerViewer('book-a', viewerA);
    pm.registerViewer('book-a', viewerA);
    pm.registerViewer('book-a', viewerA2);
    pm.registerViewer('book-b', viewerB);
    pm.registerScreen(screen1);
    pm.registerScreen(screen1);
    pm.registerScreen(screen2);

    pm.rememberPage('book-a', 6);
    pm.rememberPage('book-b', 3);

    pm.showShelf();

    expect(pm.pageOf('book-a')).toBe(0);
    expect(pm.pageOf('book-b')).toBe(0);
    // each viewer of an open Book is put back on its Cover, once however often it registered
    expect(viewerA).toHaveBeenCalledTimes(1);
    expect(viewerA2).toHaveBeenCalledTimes(1);
    expect(viewerB).toHaveBeenCalledTimes(1);
    // each Book screen is put back on the Book of its URL, once however often it registered
    expect(screen1).toHaveBeenCalledTimes(1);
    expect(screen2).toHaveBeenCalledTimes(1);

    // a later return to the Shelf resets them again: registrations last for the tab
    pm.rememberPage('book-a', 2);
    pm.showShelf();
    expect(pm.pageOf('book-a')).toBe(0);
    expect(viewerA).toHaveBeenCalledTimes(2);
    expect(screen1).toHaveBeenCalledTimes(2);
    expect(screen2).toHaveBeenCalledTimes(2);
  });

  test('the Shelf was seen', () => {
    expect(pm.shelfSeen()).toBe(false);
    pm.showShelf();
    expect(pm.shelfSeen()).toBe(true);
    pm.leaveShelf();
    expect(pm.shelfSeen()).toBe(true);
  });
});

describe('the Opening hand-off', () => {
  test('only the first viewer after the Visitor leaves the Shelf Turns the Cover; a Switch never does', () => {
    const first = {};
    const switchedTo = {};
    const later = {};

    // a fresh visit straight to a Book screen: no Opening, no Turn
    expect(pm.takeOpening(first)).toBe(false);

    pm.showShelf();
    // still on the Shelf: nothing to take
    expect(pm.takeOpening(first)).toBe(false);

    pm.leaveShelf();
    expect(pm.takeOpening(first)).toBe(true);
    // a Switch to another Book's viewer afterwards never Turns its Cover
    expect(pm.takeOpening(switchedTo)).toBe(false);
    expect(pm.takeOpening(later)).toBe(false);

    // back to the Shelf and out again: a new Opening, taken by the first viewer once more
    pm.showShelf();
    pm.leaveShelf();
    expect(pm.takeOpening(later)).toBe(true);
    expect(pm.takeOpening(switchedTo)).toBe(false);
  });

  test('Strict Mode’s second run keeps the first answer', () => {
    const viewer = {};
    const other = {};
    pm.showShelf();
    pm.leaveShelf();
    // Strict Mode runs the viewer's effect twice: the same viewer asking again gets the same answer
    expect(pm.takeOpening(viewer)).toBe(true);
    expect(pm.takeOpening(viewer)).toBe(true);
    // and the Opening is still taken: no other viewer Turns
    expect(pm.takeOpening(other)).toBe(false);
    expect(pm.takeOpening(other)).toBe(false);

    // the answer holds for that Opening only: a viewer Next kept hidden and shows again after a new Opening takes it
    pm.showShelf();
    pm.leaveShelf();
    expect(pm.takeOpening(viewer)).toBe(true);
    expect(pm.takeOpening(viewer)).toBe(true);
    expect(pm.takeOpening(other)).toBe(false);
  });
});
