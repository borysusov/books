// The hint that a Page can be pulled (#475) on the real Book screen, in a fake browser that draws nothing (#490): what it
// does as its clock runs, and what stops it. There is no CSS here, so a test sends the clock's events itself; the times,
// the fade and where the words stand are the CSS's (phone-book.css `.hint-clock`).
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { bookBox, DESKTOP, openBook, openShelf } from '../../../../testing/book-screen';
import { makeStorage, setZoom, url } from '../../../../testing/fake-browser';

// what the tab remembers starts anew with each test and each reload (`newTab`); the rest of the site's code stays
type Pulled = typeof import('../../../../opening/pulled');
const tab = vi.hoisted(() => ({}) as { pulled: Pulled });
vi.mock('../../../../opening/pulled', () => ({
  pulls: () => tab.pulled.pulls(),
  hasPulled: () => tab.pulled.hasPulled(),
  rememberPulled: () => tab.pulled.rememberPulled(),
}));
const newTab = async () => {
  vi.resetModules();
  tab.pulled = await vi.importActual<Pulled>('../../../../opening/pulled');
};
beforeEach(async () => {
  vi.stubGlobal('localStorage', makeStorage());
  await newTab();
});

type Screen = Awaited<ReturnType<typeof openBook>>;
const LAST = 8; // in a Spread: the Cover and five Spreads, then the End card and the Back cover
const step = (n: number) => `${n} / ${LAST}`;
const words = (s: Screen) => s.find('.pull-hint')?.textContent;
const lifted = (s: Screen) => !!s.find('[data-lifted]');
const cursor = (s: Screen) => s.find('.book-view')!.style.cursor;
/** The hint's clock: it runs while an open Page lies still, until the hint is over. */
const clock = (s: Screen) => s.find('.hint-clock');
const starts = (s: Screen) => s.send(clock(s), 'animationstart');
const goesOn = (s: Screen) => s.send(clock(s), 'animationiteration');
const ends = (s: Screen) => s.send(clock(s), 'animationend');
/** Runs a lift from now to its end; false when there is none. */
const lifts = async (s: Screen) => {
  await s.run(100);
  if (!lifted(s)) return false;
  await s.until(() => !lifted(s));
  return true;
};

/** By its address, on the Cover, then Turned to the first open Spread. */
const openByAddress = async (options?: Parameters<typeof openBook>[0]) => {
  const s = await openBook(options);
  await s.key('ArrowRight');
  await s.settle();
  expect(s.counter()).toBe(step(2));
  return s;
};

describe('a corner lifts by itself, with the words (#477)', () => {
  test('three times in all, with the words from the first on, and nothing is Turned', async () => {
    const s = await openByAddress();
    expect(words(s)).toBeUndefined();
    await starts(s);
    expect(words(s)).toBe(s.texts.pullHint);
    expect(await lifts(s)).toBe(true);
    for (let again = 0; again < 2; again++) {
      await goesOn(s);
      expect(await lifts(s)).toBe(true);
    }
    await ends(s);
    expect([clock(s), s.counter()]).toEqual([null, step(2)]);
  });

  test('the end of the words is not the end of the clock', async () => {
    const s = await openByAddress();
    await starts(s);
    await s.send(s.find('.pull-hint'), 'animationend');
    expect(clock(s)).not.toBeNull();
  });

  test('each time a Book opens from the Shelf, once its Cover has Turned by itself', async () => {
    const s = await openShelf();
    await s.run(3000);
    for (let opening = 0; opening < 2; opening++) {
      await s.press(0);
      await s.until(() => !!clock(s));
      expect(s.counter()).toBe(step(2));
      await starts(s);
      expect(words(s)).toBe(s.texts.pullHint);
      await s.back();
      expect(s.find('.book-screen')).toBeNull();
      await s.run(500);
    }
  });

  test('with reduced motion the words show, and nothing lifts (#499)', async () => {
    const s = await openByAddress({ screen: { reduce: true } });
    await starts(s);
    expect(words(s)).toBe(s.texts.pullHint);
    expect(await lifts(s)).toBe(false);
  });
});

test.each([
  ['a click', (s: Screen) => s.tap(900, 300), 3],
  ['an arrow key', (s: Screen) => s.key('ArrowRight'), 3],
  ['the other arrow key', (s: Screen) => s.key('ArrowLeft'), 1],
] as const)('%s during the lift Turns at once, and the hint is over', async (_, act, n) => {
  const s = await openByAddress();
  await starts(s);
  await s.run(100);
  expect(lifted(s)).toBe(true);
  await act(s);
  expect([s.counter(), s.turning(), clock(s)]).toEqual([step(n), true, null]);
  await s.settle();
  expect(clock(s)).toBeNull();
});

test('a Switch ends it; the Book it brings has no hint, nor has the one it left, come back', async () => {
  const s = await openByAddress();
  await starts(s);
  await s.key('ArrowDown');
  expect([url(), s.switching(), clock(s)]).toEqual([`/en/books/${s.shelf[1]!.slug}`, true, null]);
  await s.settle();
  await s.key('ArrowRight'); // open: a Page lies there that could lift
  await s.settle();
  expect([clock(s), s.counter()]).toEqual([null, step(2)]);
  await s.key('ArrowUp');
  await s.settle();
  expect([clock(s), s.counter()]).toEqual([null, step(2)]);
});

test('a drag up that falls back before the first lift is no Switch: the Book still has its hint', async () => {
  const s = await openByAddress();
  await s.pointer('down', 900, 300);
  for (const y of [293, 286, 280]) await s.pointer('move', 900, y);
  await s.run(100);
  expect([s.switching(), clock(s)]).toEqual([true, null]);
  for (const y of [286, 292, 298]) await s.pointer('move', 900, y);
  await s.run(300);
  await s.pointer('up', 900, 298);
  await s.settle();
  expect([url(), !!clock(s)]).toEqual([`/en/books/${s.shelf[0]!.slug}`, true]);
});

describe('after a pull, also one that falls back, the corner lifts without the words', () => {
  const pull = async (s: Screen) => {
    for (const [type, x] of [
      ['down', 900],
      ['move', 870],
      ['move', 890],
      ['up', 890],
    ] as const) {
      await s.pointer(type, x, 300);
      await s.run(50);
    }
  };
  const showsWords = async () => {
    const s = await openByAddress();
    await starts(s);
    expect(await lifts(s)).toBe(true);
    return words(s) !== undefined;
  };

  test('also after a reload', async () => {
    await pull(await openByAddress());
    expect(localStorage.length).toBe(1);
    await newTab();
    expect(await showsWords()).toBe(false);
  });

  test('with storage refused, for as long as the tab lives', async () => {
    const refuse = () => {
      throw new DOMException('refused', 'SecurityError');
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: refuse }); // as a browser does
    await pull(await openByAddress());
    expect(await showsWords()).toBe(false);
    await newTab();
    expect(await showsWords()).toBe(true);
  });
});

test('no hint on the Cover, the End card or the Back cover', async () => {
  const s = await openBook();
  await s.run(3000);
  expect(clock(s)).toBeNull();
  for (let n = 2; n <= LAST; n++) {
    await s.key('ArrowRight');
    await s.settle();
    expect(!!clock(s)).toBe(n < LAST - 1);
  }
});

describe('under a mouse, also after the first pull (#478)', () => {
  beforeEach(() => localStorage.setItem('pulled', '1'));
  const box = bookBox(DESKTOP);
  const middle = box.x + box.w / 2;
  /** The mouse, no button held, at (`x`, `y`), over `on` or the Book. */
  const mouse = async (s: Screen, x: number, y: number, on = s.book(), look = () => {}) => {
    await s.send(on, 'pointermove', { pointerId: 1, pointerType: 'mouse', buttons: 0, clientX: x, clientY: y });
    for (let t = 0; t < 100; t += 16) {
      look();
      await s.run(16);
    }
    look();
  };
  /** The open Spread's right edge, 20 px in, and a height near its top corner. */
  const edge = (s: Screen) => {
    const { width } = s.find('.drum-face[data-front] .cube-page')!.style;
    return [middle + parseFloat(width!) / 2 - 20, box.y + 80] as const;
  };

  test('no corner lifts on the Cover, the End card or the Back cover, and the End card’s link and icon keep their pointer', async () => {
    const s = await openBook();
    /** Moves all along the Book's right or left side, where a Page's corner would lift. */
    const along = async (side: 1 | -1) => {
      for (let out = 40; out < 480; out += 20)
        for (const y of [box.y + 40, box.y + box.h - 40]) {
          await mouse(s, middle + side * out, y);
          expect(lifted(s)).toBe(false);
        }
    };
    await along(1);
    await mouse(s, middle + 200, 400);
    expect(cursor(s)).toBe('grab');
    for (let n = 2; n < LAST; n++) {
      await s.key('ArrowRight');
      await s.settle();
    }
    await along(1);
    await mouse(s, middle + 200, 400);
    expect(cursor(s)).toBe('grab');
    for (const control of ['.end-write', '.end-copy']) {
      await mouse(s, middle + 200, 400, s.find(`.book-view ${control}`)!);
      expect(cursor(s)).toBe('');
    }
    await s.key('ArrowRight');
    await s.settle();
    expect(s.counter()).toBe(step(LAST));
    await along(-1);
    await mouse(s, middle - 200, 400);
    expect(cursor(s)).toBe('grab');
  });

  test('zoomed in, a lifted corner lies down and none lifts', async () => {
    const s = await openByAddress();
    await s.settle();
    const [x, y] = edge(s);
    await mouse(s, x, y);
    expect(lifted(s)).toBe(true);
    setZoom(1.05);
    await s.run(1000);
    expect(lifted(s)).toBe(false);
    await mouse(s, x - 2, y + 2);
    await s.run(1000);
    expect(lifted(s)).toBe(false);
    setZoom(1);
    await mouse(s, x, y);
    expect(lifted(s)).toBe(true);
  });

  test('a Switch with the mouse at a lifted corner lets it down, and none lifts on the way', async () => {
    const s = await openByAddress();
    await s.settle();
    const [x, y] = edge(s);
    await mouse(s, x, y);
    expect(lifted(s)).toBe(true);
    let both = 0;
    const look = () => (both += Number(s.switching() && lifted(s)));
    await s.key('ArrowDown');
    expect(s.switching()).toBe(true);
    look();
    await mouse(s, x - 2, y - 2, s.book(), look);
    await s.settle(look);
    expect(both).toBe(0);
  });
});
