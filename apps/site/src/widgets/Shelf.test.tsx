// The home screen on a first visit, and the Opening from it (#384, #425), as the real Shelf and Book screen in a fake browser
// that draws nothing (#490): what loads when, and that a tap waits for none of it.
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { DESKTOP, openShelf, PAGES } from '../testing/book-screen';
import { fetched, held, page, pictures, renderers, url } from '../testing/fake-browser';

type Screen = Awaited<ReturnType<typeof openShelf>>;
/** All that the Shelf loads ahead is in by then. */
const LONG_AFTER = 4000;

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

test('nothing loads, and the curl is not set up, before the Shelf’s own pictures are in (#384)', async () => {
  const comes = hold('/cover-256');
  const s = await openShelf();
  await s.run(500);
  /** All that was asked for of every Book so far. */
  const asked = () => s.shelf.flatMap((_, i) => [...ofBook(s, i, pictures), ...ofBook(s, i, fetched)]);
  const own = asked();
  expect(own.filter((copy) => !copy.startsWith('cover-'))).toEqual([]);
  expect(renderers).toHaveLength(0);
  comes();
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
    await phone.run(LONG_AFTER);
    const names = (s: Screen) =>
      [...ofBook(s, 0, pictures), ...ofBook(s, 0, fetched)].filter((c) => c.startsWith('page'));
    expect(new Set(names(phone).map((copy) => copy.split('-')[0]))).toEqual(new Set(['page3']));
    const desktop = await openShelf({ change });
    await desktop.run(LONG_AFTER);
    expect(ofBook(desktop, 0, fetched)).toEqual(['cover-1024.webp', 'page1-1024.webp', 'page2-1024.webp']);
  });

  test.each([
    ['1280×800', DESKTOP],
    ['390×844', { ...DESKTOP, w: 390, h: 844 }],
  ])(
    'at %s, as the copies the viewer loads: the Opening asks for none again, nor for another size',
    async (_, screen) => {
      const s = await openShelf({ screen });
      await s.run(LONG_AFTER);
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

test('the closed Book has its place in the screen’s very first commit, or the View Transition has nothing to grow the Cover into', async () => {
  const s = await openShelf();
  await s.run(LONG_AFTER);
  const placed: (string | undefined)[] = [];
  const measure = vi.spyOn(ResizeObserver.prototype, 'observe');
  onTestFinished(() => measure.mockRestore());
  // the screen measures itself in that commit
  measure.mockImplementation(() => void placed.push(s.find('.book-closed')?.style.width));
  await s.press(0);
  expect(placed[0]).toMatch(/^\d+px$/);
});

test('the curl is set up unseen while the Opening moves, and the Cover Turns as soon as it is over', async () => {
  const s = await openShelf();
  await s.run(LONG_AFTER);
  let over!: () => void;
  const finished = new Promise<void>((yes) => (over = yes));
  Object.assign(document, { activeViewTransition: { ready: Promise.resolve(), finished } });
  onTestFinished(() => void Object.assign(document, { activeViewTransition: undefined }));
  await s.press(0);
  await s.run(500);
  expect([!!s.host.querySelectorAll('.book-view').length, s.canvasShows(), s.counter()]).toEqual([
    true,
    false,
    counter(1, DESKTOP),
  ]);
  over();
  await s.run(50); // three frames
  expect([s.canvasShows(), s.turning()]).toEqual([true, true]);
});

test.each([
  ['a desktop', {}],
  ['a phone', { w: 390, h: 844, coarse: true }],
])('on %s a tap with no Page in yet opens the Book at once (#517)', async (_, screen) => {
  for (const part of ['/cover-1024', '/page']) hold(part);
  const s = await openShelf({ screen });
  await s.press(0);
  const opens = () => !onShelf(s) || !!page().querySelector('.book-opens[data-seen]');
  await s.run(300);
  expect(opens()).toBe(true);
  await s.until(() => url() === `/en/books/${s.shelf[0]!.slug}`);
});
