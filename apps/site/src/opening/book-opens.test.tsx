// The Opening on a phone and its way back (#511), as the real Shelf and Book screen in the fake browser: what the layer over
// both Screens is asked to do. How it looks and how smooth it is: `pnpm film:check` and `pnpm frames:check`.
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { bookBox, openBook, openShelf } from '../testing/book-screen';
import { layout, page, send, url, type FakeElement } from '../testing/fake-browser';
import { bookShown, openBook as opens } from './book-opens';

type Screen = Awaited<ReturnType<typeof openShelf>>;
const PHONE = { w: 390, h: 844, coarse: true };
/** Where the Shelf's three Covers lie: two tall ones and a wide one. */
const COVERS = [
  { x: 49, y: 260, w: 292, h: 366 },
  { x: 369, y: 260, w: 292, h: 366 },
  { x: 689, y: 380, w: 292, h: 239 },
];
beforeEach(() =>
  layout((el, screen) => {
    const link = el.closest('.shelf li')?.querySelector('a');
    if (link && (el === link || link.contains(el))) return COVERS[placeOnShelf(link)];
    return el.closest('.book-drum, .book-view') ? bookBox(screen) : undefined;
  }),
);
const placeOnShelf = (link: FakeElement) => {
  const li = link.closest('li')!;
  return li.parentElement!.children.indexOf(li);
};

const layer = () => page().querySelector('.book-opens[data-seen]'); // not one prepared
const part = (name: string) => layer()!.querySelector(`.book-opens-${name}`)!;
let open: Screen;
afterEach(() => landed(open)); // nothing moves on into the next test
const link = (s: Screen, i: number) => s.host.querySelectorAll('.shelf li')[i]!.querySelector('a')!;
const pageOf = (s: Screen, i: number) => `/en/books/${s.shelf[i]!.slug}`;
/** `translate(x, y) scale(…)` of each frame: the numbers in it, and whatever comes after. */
const frames = (name: string) =>
  part(name).animations[0]!.frames.map(({ transform, opacity }) => {
    const [, x, y, scale, rest] = /^translate\((.+?)px,(.+?)px\) scale\((.+?)\)(.*)$/.exec(String(transform))!;
    return { x: Number(x), y: Number(y), scale: scale!.split(',').map(Number), rest: rest!.trim(), opacity };
  });

/** The home screen on a phone, its pictures in. */
const shelf = async (screen: Record<string, unknown> = {}) => {
  const s = await openShelf({ screen: { ...PHONE, ...screen } });
  await s.run(4000);
  return (open = s);
};
/** Book `i` tapped, its layer moving. */
const tap = async (s: Screen, i: number) => {
  await s.press(i);
  await s.until(() => !!layer()?.hasAttribute('data-seen') && part('cover').animations.length > 0);
};
const landed = (s: Screen) => s.until(() => !layer());
const back = (s: Screen) => s.find('a[href=/en]');

test('a tap opens the Book, and the Screens change once it is open', async () => {
  const s = await shelf();
  const before = url();
  await tap(s, 0);
  expect(layer()!.querySelector('.phone-page')).not.toBeNull();
  expect(link(s, 0).style.visibility).toBe('hidden'); // the Book itself has left its place
  await s.run(800);
  expect(url()).toBe(before);
  await landed(s);
  expect(url()).toBe(pageOf(s, 0));
  expect(s.phoneCounter()).toContain('1');
});

test('the Book moves only once its first frame is painted', async () => {
  const s = await shelf();
  await s.press(0);
  await s.until(() => !!layer());
  const [run] = part('cover').animations;
  expect(run!.playState).toBe('paused');
  await s.run(40); // two frames
  expect(run!.playState).toBe('running');
});

describe.each([
  ['a tall Book', 0],
  ['a wide Book', 2],
])('%s', (_, i) => {
  test('keeps its Cover’s shape all the way, from its place on the Shelf to the height of the screen', async () => {
    const s = await shelf();
    await tap(s, i);
    const cover = frames('cover');
    expect(cover.every(({ scale }) => scale.length === 1)).toBe(true); // one scale, both ways
    const { x, y, w, h } = COVERS[i]!;
    expect(cover[0]).toMatchObject({ x, y, scale: [1] });
    expect(cover[0]!.rest).toMatch(/^rotateY\(-?0deg\)$/);
    const end = cover.at(-1)!;
    expect(parseFloat(end.rest.slice('rotateY('.length))).toBeLessThan(-90); // open, past its edge
    // and Page 1 has the whole screen
    expect(part('frame').animations[0]!.frames.at(-1)).toMatchObject({
      transform: 'translate(0px,0px) scale(1,1)',
      opacity: 1,
    });
    expect(h * end.scale[0]!).toBeCloseTo(PHONE.h, 0);
    expect(w * end.scale[0]!).toBeGreaterThanOrEqual(PHONE.w); // the Page never shows beside a shut Cover
    const sizes = cover.map(({ scale }) => scale[0]!);
    expect(sizes).toEqual(sizes.toSorted((a, b) => a - b)); // it never bounces
  });

  test('has its shadow with it, and as it lands the Shelf’s takes over', async () => {
    const s = await shelf();
    await tap(s, i);
    const same = () =>
      frames('shadow').forEach((f, k) => {
        const { x, y, scale } = frames('cover')[k]!;
        expect(f).toMatchObject({ x, y, scale });
      });
    same();
    expect(frames('shadow')[0]!.opacity).toBe(1);
    await landed(s);
    await s.click(back(s));
    await s.until(() => !!s.find('.shelf') && !!layer());
    same();
    expect(frames('shadow').at(-1)).toMatchObject({ ...{ x: COVERS[i]!.x, y: COVERS[i]!.y }, opacity: 1 });
    expect(link(s, i).style.visibility).toBe('hidden');
    await landed(s);
    expect(link(s, i).style.visibility).toBe('');
  });
});

test('on an iPhone the Page grows to the whole glass, under Safari’s bars too, and goes back from it', async () => {
  const [TOP, BOTTOM] = [62, 98];
  const s = await shelf();
  const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Version/27.0 Mobile Safari/604.1');
  const supports = vi.spyOn(CSS, 'supports').mockReturnValue(true);
  onTestFinished(() => [agent, supports].forEach((spy) => spy.mockRestore()));
  Object.assign(screen, { height: PHONE.h + TOP + BOTTOM }); // the glass; until the next test sets its own
  await s.act(() => void send(null, 'resize'));
  await tap(s, 0);
  // the layer starts above the window, so the Cover sets off from its place on the Shelf all the same
  const { x, y, w, h } = COVERS[0]!;
  expect(frames('cover')[0]).toMatchObject({ x, y: y + TOP, scale: [1] });
  const { width, height } = part('frame').style;
  expect([width, height]).toEqual([`${PHONE.w}px`, `${PHONE.h + TOP + BOTTOM}px`]);
  expect(h * frames('cover').at(-1)!.scale[0]!).toBeCloseTo(PHONE.h + TOP + BOTTOM, 0);
  expect(w).toBeLessThan(PHONE.w);
  expect(scrollY).toBe(TOP); // the page itself lies under the clock, all the way
  await landed(s);
  expect(scrollY).toBe(TOP);
  await s.click(back(s));
  await s.until(() => !!layer()?.hasAttribute('data-closing') && url() === '/en');
  expect(frames('cover').at(-1)).toMatchObject({ x, y: y + TOP, scale: [1] });
  expect(scrollY).toBe(TOP);
  await landed(s);
  expect(scrollY).toBe(0);
});

test('a Book whose first Pages a phone skips opens on the first one it shows, in that Page’s colours', async () => {
  const skip = { from: 0, to: 1, skip: true as const };
  const s = await openShelf({
    screen: PHONE,
    change: (book) => ({
      pages: book.pages.map((p, i) => ({
        ...p,
        bars: [[`#0000${i + 10}`, `#1111${i + 10}`]],
        ...(i < 2 && { crops: [skip] }),
      })),
    }),
  });
  open = s;
  await s.run(4000);
  await tap(s, 0);
  expect(document.documentElement.style.getPropertyValue('--bar-top')).toBe('#000012');
  const picture = part('frame').querySelector('.phone-page img') as unknown as HTMLImageElement;
  expect(picture.src).toContain('page3');
  await landed(s);
  expect(s.find('.phone-still .phone-page img')!.getAttribute('src')).toContain('page3');
});

test('only transform and opacity move, which the browser runs beside a busy page', async () => {
  const s = await shelf();
  const moved = () =>
    [layer()!, ...layer()!.querySelectorAll('[class]')].flatMap((el) =>
      el.animations.flatMap((a) => a.frames.flatMap(Object.keys)),
    );
  await tap(s, 0);
  const opening = moved();
  await landed(s);
  await s.click(back(s));
  await s.until(() => !!layer());
  expect(new Set([...opening, ...moved()])).toEqual(new Set(['transform', 'opacity']));
});

test('the back button closes the Book from the Page it is on, onto its Cover', async () => {
  const s = await shelf();
  await tap(s, 1);
  await landed(s);
  await s.until(() => s.find('.phone-turns button[aria-disabled=true]') !== null);
  await s.run(1500);
  await s.key('ArrowRight');
  await s.run(100);
  await s.settle();
  const shown = s.find('.phone-still .phone-page img')!.getAttribute('src') ?? '';
  await s.click(back(s));
  await s.until(() => url() === '/en');
  await s.run(16);
  expect(layer()!.querySelector('.phone-page img')!.getAttribute('src') ?? '').toBe(shown);
  expect(link(s, 1).style.visibility).toBe('hidden');
  await landed(s);
  expect(link(s, 1).style.visibility).toBe('');
});

test('the back button in the middle of the opening closes the Book again, and the Screens never change', async () => {
  const s = await shelf();
  const before = url();
  await tap(s, 0);
  await s.run(200);
  await s.click(part('back'));
  await landed(s);
  expect(url()).toBe(before);
  expect(link(s, 0).style.visibility).toBe('');
});

describe('a finger on the Page before its Turns can be drawn', () => {
  const RIGHT = PHONE.w * 0.8;
  const LEFT = PHONE.w * 0.2;
  const finger = async (s: Screen, on: FakeElement, from: number, to = from) => {
    const at = (clientX: number) => ({ clientX, clientY: 400 });
    await s.send(on, 'touchstart', { touches: [at(from)] });
    await s.send(on, 'touchend', { touches: [], changedTouches: [at(to)] });
  };
  const turned = async (s: Screen) => {
    await s.until(() => !layer() && s.canvasShows());
    await s.settle();
    return s.phoneCounter();
  };

  test.each([
    ['a tap on the right half', RIGHT, RIGHT, 'Page 2 of 10'],
    ['a swipe to the left', LEFT * 2, LEFT, 'Page 2 of 10'],
    ['a tap on the left half', LEFT, LEFT, 'Page 1 of 10'],
  ])('while the Book opens: %s', async (_, from, to, place) => {
    const s = await shelf();
    await tap(s, 0);
    await s.run(500);
    await finger(s, part('frame'), from, to);
    expect(await turned(s)).toBe(place);
  });

  test('on the Book screen, before the canvas is up', async () => {
    const s = (open = await openShelf({ screen: PHONE }));
    await s.press(0);
    await s.until(() => !!s.find('.phone-screen'));
    expect(s.canvasShows()).toBe(false);
    await finger(s, s.find('.phone-screen')!, RIGHT);
    expect(await turned(s)).toBe('Page 2 of 10');
  });

  test('a press on the Cover as it swings open Turns nothing', async () => {
    const s = await shelf();
    await tap(s, 0);
    await finger(s, part('cover'), RIGHT);
    expect(await turned(s)).toBe('Page 1 of 10');
  });
});

describe('the Book screen comes late', () => {
  const copy = (name: string) => [{ w: 800, h: 1000, url: `/${name}.webp` }];
  const look = {
    aspect: 0.8,
    pages: [copy('cover'), copy('page1'), copy('page2')],
    crops: [undefined, undefined, undefined],
    blurs: [],
    bars: [undefined, [['#111111', '#222222']] as [string, string][]],
    sides: [],
  };
  const bars = () => document.documentElement.dataset.bars;

  test('a press on the back button meanwhile is not lost: the Book closes as soon as it is there', async () => {
    const s = await shelf();
    await s.act(() => void opens('late', link(s, 0) as unknown as HTMLElement, look, () => {}));
    await s.run(700);
    await s.click(part('back'));
    let closed = 0;
    void bookShown(page() as unknown as HTMLElement, { goBack: () => closed++, turn: () => {} });
    expect(closed).toBe(1);
    await s.act(() => void send(null, 'popstate'));
  });

  test('closed before that, the bars are the site’s again', async () => {
    const s = await shelf();
    await s.act(() => void opens('early', link(s, 0) as unknown as HTMLElement, look, () => {}));
    await s.run(200);
    expect(bars()).toBe('');
    await s.click(part('back'));
    await landed(s);
    await s.run(700);
    expect(bars()).toBeUndefined();
  });
});

test('the browser’s own Back in the middle of it shows the Shelf at once, and no Book opens after it', async () => {
  const s = await shelf();
  const before = url();
  await tap(s, 0);
  await s.run(100);
  await s.act(() => void send(null, 'popstate'));
  expect(layer()).toBeNull();
  expect(link(s, 0).style.visibility).toBe('');
  await s.run(1000);
  expect(url()).toBe(before);
});

test('two Covers tapped one after the other: the second opens, and neither is missing from the Shelf', async () => {
  const s = await shelf();
  await tap(s, 0);
  await s.run(100);
  await tap(s, 1);
  expect(link(s, 0).style.visibility).toBe('');
  await landed(s);
  expect(url()).toBe(pageOf(s, 1));
});

test.each(['from the Shelf', 'after a direct visit'])(
  'a double tap on the back button goes back once (%s)',
  async (way) => {
    const direct = way !== 'from the Shelf';
    const s = direct ? (open = await openBook({ screen: PHONE })) : await shelf();
    if (!direct) {
      await tap(s, 0);
      await landed(s);
    }
    const gone = vi.spyOn(history, 'replaceState');
    onTestFinished(() => gone.mockRestore());
    const button = back(s);
    await s.act(() => {
      send(button, 'click', { button: 0 });
      send(button, 'click', { button: 0 });
    });
    await s.run(100);
    await landed(s);
    expect(gone).toHaveBeenCalledTimes(1);
  },
);

test('the Books are painted ahead on the idle Shelf, and a tap moves that very layer', async () => {
  const s = await shelf();
  const ahead = [...page().querySelectorAll('.book-opens')];
  expect(ahead).toHaveLength(s.shelf.length);
  await tap(s, 1);
  expect(layer()).toBe(ahead[1]);
  await landed(s);
  expect(page().querySelector('.book-opens')).toBeNull(); // they go with the Shelf
});

test('after a direct visit too the Book closes onto its Cover', async () => {
  const s = (open = await openBook({ start: 0, screen: PHONE }));
  await s.click(back(s));
  await s.until(() => !!layer());
  expect(url()).toBe('/en');
  expect(link(s, 0).style.visibility).toBe('hidden');
  expect(frames('cover').at(-1)).toMatchObject({ x: COVERS[0]!.x, y: COVERS[0]!.y, scale: [1] });
  await landed(s);
  expect(link(s, 0).style.visibility).toBe('');
});

test('another Cover tapped while a Book still closes opens at once, and the first is back in its place', async () => {
  const s = await shelf();
  await tap(s, 0);
  await landed(s);
  await s.click(back(s));
  await s.until(() => url() === '/en');
  await s.run(100);
  expect(layer()).not.toBeNull();
  await tap(s, 1);
  expect(link(s, 0).style.visibility).toBe('');
  await landed(s);
  expect(url()).toBe(pageOf(s, 1));
});

test.each([
  ['with reduced motion', { reduce: true }],
  ['on a desktop', { w: 1280, h: 800, coarse: false }],
])('%s there is no such layer', async (_, screen) => {
  const s = await shelf(screen);
  await s.send(link(s, 0), 'pointerdown');
  await s.press(0);
  await s.run(100);
  expect(layer()).toBeNull();
  expect(url()).toBe(pageOf(s, 0));
});
