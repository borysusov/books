// The hint that a Page can be pulled (#475) on the real Book screen, in a fake browser that draws nothing (#490): when the
// corner lifts and the words come, and what stops or keeps them. Where the words stand is a browser test's (pull-hint.e2e.ts).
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
const pulledBefore = () => localStorage.setItem('pulled', '1');
beforeEach(async () => {
  vi.stubGlobal('localStorage', makeStorage());
  await newTab();
});

type Screen = Awaited<ReturnType<typeof openBook>>;
const LAST = 8; // in a Spread: the Cover and five Spreads, then the End card and the Back cover
const step = (n: number) => `${n} / ${LAST}`;
const words = (s: Screen) => s.find('.pull-hint')?.textContent;
const hint = (s: Screen) => s.find('.book-hint')!.getAttribute('data-hint');
const lifted = (s: Screen) => !!s.find('[data-lifted]');
const cursor = (s: Screen) => s.find('.book-view')!.style.cursor;

type Seen = 'lifts' | 'lies flat' | 'words' | 'fading' | 'gone';
/** Writes down what the hint does, a frame at a time, while the test lets time pass with `pass` or `until`. */
const record = (s: Screen) => {
  const seen: Seen[] = [];
  const now = { lifted: false, words: false, leaving: false };
  const look = () => {
    const is = { lifted: lifted(s), words: words(s) !== undefined, leaving: hint(s) === 'leaving' };
    if (is.lifted !== now.lifted) seen.push(is.lifted ? 'lifts' : 'lies flat');
    if (is.words && !now.words) seen.push('words');
    if (is.leaving && !now.leaving) seen.push('fading');
    if (!is.words && now.words) seen.push('gone');
    Object.assign(now, is);
  };
  return {
    seen,
    count: (what: Seen) => seen.filter((one) => one === what).length,
    until: (done: () => boolean) => s.until(done, look),
    async pass(ms: number) {
      look();
      for (let t = 0; t < ms; t += 16) {
        await s.run(16);
        look();
      }
    },
  };
};
/** Longer than any wait of the hint: were another lift to come, it would by then. */
const LONG = 9000;

/** By its address, on the Cover, then Turned to the first open Spread. */
const openByAddress = async (options?: Parameters<typeof openBook>[0]) => {
  const s = await openBook(options);
  await s.key('ArrowRight');
  expect(s.counter()).toBe(step(2));
  return s;
};
/** From the Shelf, by its Cover, which Turns by itself. */
const press = async (s: Screen) => {
  await s.press(0);
  await s.until(() => s.counter() === step(2));
};
const openFromShelf = async (options?: Parameters<typeof openShelf>[0]) => {
  const s = await openShelf(options);
  await s.run(3000);
  await press(s);
  return s;
};
const reduced = { screen: { reduce: true } };

describe('a corner lifts by itself, with the words (#477)', () => {
  test('after a Book opens from the Shelf; both go by themselves, and nothing is Turned', async () => {
    const s = await openFromShelf();
    const r = record(s);
    await r.until(() => words(s) !== undefined);
    expect(words(s)).toBe(s.texts.pullHint);
    await r.until(() => r.seen.includes('gone'));
    expect(r.seen).toEqual(['words', 'lifts', 'lies flat', 'fading', 'gone']);
    expect(s.counter()).toBe(step(2));
  });

  test('while the Visitor does nothing three times in all, with the words only at the first', async () => {
    const s = await openByAddress();
    const r = record(s);
    await r.pass(4 * LONG);
    expect(hint(s)).toBe('over');
    expect([r.count('lifts'), r.count('lies flat'), r.count('words')]).toEqual([3, 3, 1]);
    expect(s.counter()).toBe(step(2));
  });

  test('without the words for who has pulled a Page before, and a Turn ends it', async () => {
    pulledBefore();
    const s = await openByAddress();
    const r = record(s);
    await r.until(() => r.seen.includes('lifts'));
    expect(hint(s)).toBe('again');
    await s.key('ArrowRight');
    expect(s.counter()).toBe(step(3));
    await r.pass(LONG);
    expect(hint(s)).toBe('over');
    expect([r.count('lifts'), r.count('words')]).toEqual([1, 0]);
  });
});

describe('during the lift', () => {
  test.each([
    ['a click', (s: Screen) => s.tap(900, 300), 3],
    ['an arrow key', (s: Screen) => s.key('ArrowRight'), 3],
    ['the other arrow key', (s: Screen) => s.key('ArrowLeft'), 1],
  ] as const)('%s Turns at once, the words go, and no lift comes again', async (_, act, n) => {
    const s = await openByAddress();
    const r = record(s);
    await r.until(() => r.seen.includes('lifts'));
    await act(s);
    expect([s.counter(), s.turning()]).toEqual([step(n), true]);
    await r.pass(500);
    expect(words(s)).toBeUndefined();
    await r.pass(LONG);
    expect(hint(s)).toBe('over');
    expect([r.count('lifts'), r.count('words')]).toEqual([1, 1]);
  });

  test('a Switch works at once, the words go, and the Book it brings shows no hint; nor does the one it left, come back', async () => {
    const s = await openByAddress();
    const r = record(s);
    await r.until(() => r.seen.includes('lifts'));
    await s.key('ArrowDown');
    expect([url(), s.switching()]).toEqual([`/en/books/${s.shelf[1]!.slug}`, true]);
    await r.pass(500);
    expect(words(s)).toBeUndefined();
    await s.settle();
    expect(hint(s)).toBe('over');
    await s.key('ArrowRight'); // open: a Page lies there that could lift
    await r.pass(LONG);
    expect([hint(s), s.counter()]).toEqual(['over', step(2)]);
    await s.key('ArrowUp');
    await s.settle();
    await r.pass(LONG);
    expect([url(), hint(s)]).toEqual([`/en/books/${s.shelf[0]!.slug}`, 'over']);
    expect([r.count('lifts'), r.count('words')]).toEqual([1, 1]);
  });
});

describe('with reduced motion (#499)', () => {
  test('nothing lifts; the words show once and go by themselves', async () => {
    const s = await openByAddress(reduced);
    const r = record(s);
    await r.until(() => words(s) !== undefined);
    await r.pass(3500);
    expect(r.seen).toEqual(['words']);
    await r.pass(4 * LONG);
    expect(r.seen).toEqual(['words', 'fading', 'gone']);
    expect([hint(s), s.counter()]).toEqual(['over', step(2)]);
  });

  test.each([
    ['a click', (s: Screen) => s.tap(900, 300)],
    ['an arrow key', (s: Screen) => s.key('ArrowRight')],
    [
      'a pull, still held,',
      async (s: Screen) => {
        await s.pointer('down', 900, 300);
        await s.pointer('move', 870, 300);
      },
    ],
  ] as const)('%s sends the words away at once, and they never come again', async (_, act) => {
    const s = await openByAddress(reduced);
    const r = record(s);
    await r.until(() => words(s) !== undefined);
    await act(s);
    await r.pass(50);
    expect(r.seen).toEqual(['words', 'fading']);
    await r.pass(500);
    expect(r.seen).toEqual(['words', 'fading', 'gone']);
    await r.pass(LONG);
    expect([hint(s), r.count('words')]).toEqual(['over', 1]);
  });
});

test('a drag up that falls back is no Switch: the Book still shows its hint', async () => {
  const s = await openByAddress();
  await s.until(() => hint(s) === 'soon');
  await s.pointer('down', 900, 300);
  for (const y of [293, 286, 280]) await s.pointer('move', 900, y);
  await s.run(100);
  expect(s.switching()).toBe(true);
  for (const y of [286, 292, 298]) await s.pointer('move', 900, y);
  await s.run(300);
  await s.pointer('up', 900, 298);
  await s.until(() => words(s) !== undefined);
  expect(url()).toBe(`/en/books/${s.shelf[0]!.slug}`);
});

describe('what the Visitor has done before', () => {
  test('a click or a key does not stop the hint: the next opening shows it again', async () => {
    const s = await openByAddress(reduced);
    await s.until(() => words(s) !== undefined);
    await s.tap(900, 300);
    expect(s.counter()).toBe(step(3));
    await s.run(LONG);
    await newTab();
    const next = await openByAddress(reduced);
    await next.until(() => words(next) !== undefined);
  });

  // Next keeps the Screen that was left, hidden, and shows the same one again
  test('with nothing pulled, a Book opened again from the Shelf shows the hint again', async () => {
    const s = await openFromShelf(reduced);
    await s.until(() => words(s) !== undefined);
    await s.back();
    expect([url(), s.find('.book-screen')]).toEqual(['/en', null]);
    await s.run(500);
    await press(s);
    expect(words(s)).toBeUndefined();
    await s.until(() => words(s) !== undefined);
    expect(words(s)).toBe(s.texts.pullHint);
  });

  test('after a pull, also one that falls back, no Book shows the words again, also after a reload', async () => {
    const s = await openByAddress(reduced);
    await s.until(() => words(s) !== undefined);
    for (const [type, x] of [
      ['down', 900],
      ['move', 870],
      ['move', 890],
      ['up', 890],
    ] as const) {
      await s.pointer(type, x, 300);
      await s.run(50);
    }
    await s.until(() => words(s) === undefined);
    expect(s.counter()).toBe(step(2));
    expect(localStorage.length).toBe(1);
    for (const start of [1, 0]) {
      const next = await openByAddress({ ...reduced, start });
      const r = record(next);
      await r.pass(LONG);
      expect([hint(next), r.seen]).toEqual(['over', []]);
      await newTab();
    }
  });

  test('with storage refused the Book works, and a pull stops the words for the tab', async () => {
    const refuse = () => {
      throw new DOMException('refused', 'SecurityError');
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: refuse }); // as a browser does
    const s = await openFromShelf(reduced);
    await s.until(() => words(s) !== undefined);
    await s.drag([
      [900, 300],
      [500, 300],
    ]);
    expect(s.counter()).toBe(step(3));
    await s.run(500);
    await s.back();
    await s.run(500);
    await press(s);
    const r = record(s);
    await r.pass(LONG);
    expect([hint(s), r.seen]).toEqual(['over', []]);
  });
});

test('no hint on the Cover, the End card or the Back cover', async () => {
  const s = await openBook();
  const r = record(s);
  await r.pass(LONG);
  expect(hint(s)).toBe('due'); // not `soon`: it waits for an open Page
  // on to the End card with no stop, then to the Back cover
  for (let n = 2; n < LAST; n++) await s.key('ArrowRight');
  for (const n of [LAST - 1, LAST]) {
    if (n === LAST) await s.key('ArrowRight');
    await s.settle();
    await r.pass(LONG);
    expect([s.counter(), hint(s)]).toEqual([step(n), 'due']);
  }
  expect(r.seen).toEqual([]);
});

describe('under a mouse, also after the first pull (#478)', () => {
  beforeEach(pulledBefore);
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
    const { width } = s.find('.book-still .cube-page')!.style;
    return [middle + parseFloat(width!) / 2 - 20, box.y + 80] as const;
  };

  test('no corner lifts on the Cover, the End card or the Back cover, and the End card’s link and icon keep their pointer', async () => {
    vi.stubEnv('CONTACT_EMAIL', 'owner@example.com');
    const s = await openBook();
    vi.unstubAllEnvs();
    const r = record(s);
    /** Moves all along the Book's right or left side, where a Page's corner would lift. */
    const along = async (side: 1 | -1) => {
      for (let out = 40; out < 480; out += 20)
        for (const y of [box.y + 40, box.y + box.h - 40]) {
          await mouse(s, middle + side * out, y);
          await r.pass(16);
        }
      expect(r.seen).toEqual([]);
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
    for (const on of ['.cube', '.book-view']) await mouse(s, x - 2, y - 2, s.find(on)!, look);
    await s.settle(look);
    expect(both).toBe(0);
  });
});
