// The home screen on a first visit, and the Opening from it (#384, #425), as the real Shelf and Book screen in a fake browser
// that draws nothing (#490): what loads when, and what a press waits for. How the Covers rise is CSS: shelf.e2e.ts.
import { describe, expect, test } from 'vitest';
import { DESKTOP, openShelf, PAGES } from '../testing/book-screen';
import { fetched, held, pictures, renderers, url } from '../testing/fake-browser';

type Screen = Awaited<ReturnType<typeof openShelf>>;
/** Longer than a press is held for the Shelf's own rise (`HOLD`): one that comes later must wait too. */
const LONG_AFTER_RISE = 4000;

/** Holds every picture with `part` in its address until it is called. */
const hold = (part: string) => {
  let come!: () => void;
  held.set(part, new Promise((yes) => (come = yes)));
  return come;
};
/** The copies `from` has of Book `i`, by name. */
const ofBook = (s: Screen, i: number, from: string[]) =>
  from.flatMap((address) => address.split(`/books/${s.shelf[i]!.slug}/`)[1] ?? []);
const onShelf = (s: Screen) => s.find('.shelf') !== null;
const counter = (n: number, screen: { w: number; h: number }) =>
  `${n} / ${screen.w > screen.h ? PAGES / 2 + 3 : PAGES + 3}`;

test('nothing loads, and the curl is not set up, before the Shelf’s own pictures are in and every Cover has risen (#384)', async () => {
  const comes = hold('/cover-256');
  const s = await openShelf();
  await s.run(500);
  /** All that was asked for of every Book so far. */
  const asked = () => s.shelf.flatMap((_, i) => [...ofBook(s, i, pictures), ...ofBook(s, i, fetched)]);
  const own = asked();
  expect(own.filter((copy) => !copy.startsWith('cover-'))).toEqual([]);
  const list = s.find('.shelf')!;
  expect(list.hasAttribute('data-wait')).toBe(true); // the rise is held
  comes();
  await s.until(() => !list.hasAttribute('data-wait'));
  // the last of three Covers is up 780 ms on
  await s.run(700);
  expect([asked(), renderers.length]).toEqual([own, 0]);
  await s.run(500);
  expect(asked().length).toBeGreaterThan(own.length);
  expect(renderers).toHaveLength(1);
});

describe('the Shelf loads ahead the Pages each Cover Turn shows (#241)', () => {
  test('on a phone the first Page it shows; on a desktop the first Spread, whatever a phone skips (#512)', async () => {
    const change: NonNullable<Parameters<typeof openShelf>[0]>['change'] = ({ pages }) => ({
      pages: pages.map((p, i) => (i < 2 ? { ...p, crops: [{ from: 0, to: 1, skip: true as const }] } : p)),
    });
    const phone = await openShelf({ screen: { w: 390, h: 844, coarse: true }, change });
    await phone.run(LONG_AFTER_RISE);
    const names = (s: Screen) =>
      [...ofBook(s, 0, pictures), ...ofBook(s, 0, fetched)].filter((c) => c.startsWith('page'));
    expect(new Set(names(phone).map((copy) => copy.split('-')[0]))).toEqual(new Set(['page3']));
    const desktop = await openShelf({ change });
    await desktop.run(LONG_AFTER_RISE);
    expect(ofBook(desktop, 0, fetched)).toEqual(['cover-1024.webp', 'page1-1024.webp', 'page2-1024.webp']);
  });

  test.each([
    ['1280×800', DESKTOP],
    ['390×844', { ...DESKTOP, w: 390, h: 844 }],
  ])(
    'at %s, as the copies the viewer loads: the Opening asks for none again, nor for another size',
    async (_, screen) => {
      const s = await openShelf({ screen });
      await s.run(LONG_AFTER_RISE);
      const ahead = ofBook(s, 0, fetched);
      expect(ahead).toEqual(['cover-1024.webp', 'page1-1024.webp', 'page2-1024.webp']);
      expect([ofBook(s, 1, fetched), ofBook(s, 2, fetched)]).toEqual([ahead, ahead]);
      const asked = () => [...ofBook(s, 0, pictures), ...ofBook(s, 0, fetched)];
      const had = asked(); // with the Cover as the Shelf shows it
      await s.press(0);
      await s.until(() => s.counter() === counter(2, screen));
      await s.settle();
      await s.run(3000);
      const others = asked().filter((copy) => !had.includes(copy));
      expect(others.length).toBeGreaterThan(0); // the Pages past those
      expect(others.filter((copy) => /^(cover|page1|page2)-/.test(copy))).toEqual([]);
    },
  );
});

describe('a press before a Book’s first Pages are in (#425)', () => {
  const lifted = (s: Screen) => s.find('.shelf [data-held]');

  test('lifts its Cover, and the Book opens once they are, with nothing left to wait for', async () => {
    const comes = [hold('/cover-1024'), hold('/page1-'), hold('/page2-')];
    const s = await openShelf();
    await s.run(LONG_AFTER_RISE);
    await s.press(0);
    expect(lifted(s)!.querySelector('a')!.getAttribute('href')).toBe(`/en/books/${s.shelf[0]!.slug}`);
    for (const come of comes) {
      await s.run(200);
      expect(onShelf(s)).toBe(true);
      come();
    }
    await s.until(() => !onShelf(s));
    expect(url()).toBe(`/en/books/${s.shelf[0]!.slug}`);
    // the viewer has them from the Shelf: Safari would ask for them again, and the Book stand closed meanwhile. (The still
    // image under the canvas asks for its own once the Cover Turns, which waits for nothing)
    const again = () => pictures.filter((address) => /^\/books\/.*\/(cover-1024|page1-|page2-)/.test(address));
    let before: string[] = [];
    await s.until(
      () => s.turning(),
      () => s.turning() || (before = ofBook(s, 0, again())),
    );
    expect(s.counter()).toBe(counter(2, DESKTOP));
    expect(before).toEqual([]);
  });

  test('opens the Book all the same when they do not come', async () => {
    for (const part of ['/cover-1024', '/page1-', '/page2-']) hold(part);
    const s = await openShelf();
    await s.run(LONG_AFTER_RISE);
    await s.press(0);
    await s.run(900); // it is held for a second (`TAP_HOLD`)
    expect([onShelf(s), !!lifted(s)]).toEqual([true, true]);
    await s.run(200);
    expect([onShelf(s), url()]).toEqual([false, `/en/books/${s.shelf[0]!.slug}`]);
  });
});
