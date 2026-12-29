// What a Visitor presses on the Book screen and what it then shows (#489): the real screen, curl and Switch, in a fake
// browser that draws nothing. Each rule was a browser test until its unit test had caught the same fault.
import type { Book } from '@books/books';
import { bookPlaces } from '@books/page-curl/frame';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { bookBox, DESKTOP, openBook, PAGES } from '../../../../testing/book-screen';
import { fetched, held, onCanvas, pictures, url, type FakeElement } from '../../../../testing/fake-browser';

type Screen = Awaited<ReturnType<typeof openBook>>;
const SMALL = { w: 390, h: 844 }; // with a mouse, so no phone: one Page at a time
const END = 7; // in a Spread: the Cover and five Spreads, then the End card and the Back cover
const LAST = 8;

/** The address, the page's title, the printed Title, the counter and the dots all say Book `i`, at step `n`. */
const onBook = (s: Screen, i: number, n = 1) => {
  expect([url(), document.title, s.title(), s.dot(), s.counter()]).toEqual([
    `/en/books/${s.shelf[i]!.slug}`,
    ...[`Title ${i + 1}`, `Title ${i + 1}`],
    i,
    `${n} / ${LAST}`,
  ]);
};
const turnTo = async (s: Screen, n: number, last = LAST) => {
  for (let at = Number(s.counter().split(' ')[0]) + 1; at <= n; at++) {
    await s.key('ArrowRight');
    await s.settle();
  }
  expect(s.counter()).toBe(`${n} / ${last}`);
};
/** Book `i`'s side of the drum, and the one in front. */
const face = (s: Screen, i: number) => s.host.querySelectorAll('.drum-face')[i]!;
const front = (s: Screen) => s.find('.drum-face[data-front]')!;
const endCard = (s: Screen) => s.find('.end-card')!.getAttribute('aria-hidden');
/** A trackpad swipe up or down: the finger's own part, and its momentum. */
const swipe = (dy: number) => Array.from({ length: 12 }, () => [0, dy] as const);
const UP: [number, number][] = [
  [600, 640],
  [600, 300],
];
const DOWN: [number, number][] = [
  [600, 300],
  [600, 640],
];

describe('a Switch goes round the Shelf (#406)', () => {
  test.each([
    ['wheel', (s: Screen) => s.wheel(swipe(-30)), (s: Screen) => s.wheel(swipe(30))],
    ['vertical swipe', (s: Screen) => s.drag(DOWN), (s: Screen) => s.drag(UP)],
  ])('%s: up from the first Book to the last, down from the last to the first', async (_, up, down) => {
    const s = await openBook();
    await up(s);
    await s.settle();
    onBook(s, 2);
    await s.run(500);
    await down(s);
    await s.settle();
    onBook(s, 0);
  });
});

describe('a Switch keeps each Book as it was left', () => {
  test('from the End card and back shows the End card', async () => {
    const s = await openBook();
    await turnTo(s, END);
    expect(endCard(s)).toBe('false');
    await s.key('ArrowDown');
    await s.settle();
    onBook(s, 1);
    await s.key('ArrowUp');
    await s.settle();
    onBook(s, 0, END);
    expect(endCard(s)).toBe('false');
  });

  /** Runs a Switch to its end, and a little on: what the drum brings, what the counter says, and whether a Sheet moves once it stands still. */
  const arrival = async (s: Screen, act: () => Promise<void>) => {
    const seen = { closed: false, open: false, turning: false };
    const counters = new Set<string>();
    const look = () => {
      seen.closed ||= !!front(s).querySelector('.face-cover');
      seen.open ||= !!front(s).querySelector('.face-board');
      if (s.switching()) counters.add(s.counter());
      else if (counters.size) seen.turning ||= s.turning();
    };
    await act();
    look();
    await s.until(() => !s.switching(), look);
    for (let i = 0; i < 30; i++) {
      await s.run(16);
      look();
    }
    return { ...seen, counters: [...counters] };
  };

  test.each([
    ['↓ and wheel', (s: Screen) => s.key('ArrowDown'), (s: Screen) => s.wheel(swipe(30))],
    ['swipe and Book dot', (s: Screen) => s.drag(UP), (s: Screen) => s.click(s.dots()[2]!)],
  ])(
    'by %s: a Book never opened arrives on its Cover, one left open arrives open, and no Sheet Turns after it (#426)',
    async (_, first, second) => {
      const s = await openBook();
      for (const [i, act] of [first, second].entries()) {
        await turnTo(s, 2);
        expect(await arrival(s, () => act(s))).toEqual({
          closed: true,
          open: false,
          turning: false,
          counters: [`1 / ${LAST}`],
        });
        onBook(s, i + 1);
      }
      expect(await arrival(s, () => s.key('ArrowUp'))).toEqual({
        closed: false,
        open: true,
        turning: false,
        counters: [`2 / ${LAST}`],
      });
      onBook(s, 1, 2);
    },
  );

  test('a drag from an open Book shows the other one on its Cover, springs back, and leaves both as they were (#426)', async () => {
    const s = await openBook();
    await turnTo(s, 2);
    await s.drag([UP[0]!, [600, 560]], false);
    const to = face(s, 1);
    expect([to.style.opacity, !!to.querySelector('.face-cover'), !!to.querySelector('.face-board')]).toEqual([
      '1',
      true,
      false,
    ]);
    onBook(s, 0, 2); // until the release it is still on the Book it may leave
    await s.pointer('up', 600, 560);
    await s.settle();
    onBook(s, 0, 2);
    await s.key('ArrowDown');
    await s.settle();
    onBook(s, 1);
  });

  const placeOf = ({ style }: FakeElement) =>
    Object.fromEntries((['left', 'top', 'width', 'height'] as const).map((k) => [k, parseFloat(style[k]!)]));
  test.each([
    ['390×844', SMALL, PAGES + 3],
    ['1280×800', DESKTOP, LAST],
  ])(
    'at %s a closed Book is as large on the drum as it lies, on its Cover and on its Back cover, and comes back as it was left (#425, #426)',
    async (_, screen, last) => {
      const s = await openBook({ screen });
      await turnTo(s, last, last);
      const box = bookBox(screen);
      const arrives = async (key: string, i: number, side: 'front' | 'back') => {
        const { cover: printed, pages, backCover } = s.shelf[i]!;
        await s.key(key);
        const cover = front(s).querySelector('.face-cover')!;
        expect(cover.hasAttribute('data-back')).toBe(side === 'back');
        const onDrum = placeOf(cover);
        await s.settle();
        expect(placeOf(front(s).querySelector('.face-cover')!)).toEqual(onDrum);
        const shapes = {
          aspect: pages[0]!.w / pages[0]!.h,
          coverAspect: printed.w / printed.h,
          backAspect: backCover!.w / backCover!.h,
        };
        const room = { x: -box.x, y: -box.y, w: screen.w, h: screen.h };
        const { x, y, w, h } = bookPlaces(shapes, { w: box.w, h: box.h, room }, screen.w > screen.h)[side].large;
        expect(onDrum).toEqual({ left: x, top: y, width: w, height: h });
      };
      await arrives('ArrowDown', 1, 'front');
      expect(s.counter()).toBe(`1 / ${last}`);
      await arrives('ArrowUp', 0, 'back');
      expect([s.counter(), s.spoken()]).toEqual([`${last} / ${last}`, s.texts.backCover]);
    },
  );
});

describe('while the drum turns', () => {
  test('the counter shows the new Book from the key press on, and never blanks (#220)', async () => {
    const s = await openBook();
    await turnTo(s, 2);
    await s.key('ArrowDown');
    const seen = new Set([s.counter()]);
    await s.settle(() => seen.add(s.counter()));
    expect([...seen]).toEqual([`1 / ${LAST}`]);
  });

  test('a Turn is for the incoming Book: the one it leaves does not Turn', async () => {
    const s = await openBook();
    await s.key('ArrowDown');
    expect(s.switching()).toBe(true);
    await s.key('ArrowRight');
    await s.settle();
    onBook(s, 1, 2);
    await s.key('ArrowUp');
    await s.settle();
    onBook(s, 0);
  });

  test.each([
    ['a click on the Book', (s: Screen) => s.tap(700, 400)],
    ['→', (s: Screen) => s.key('ArrowRight')],
    ['the next arrow', (s: Screen) => s.click(s.turnButton('next'))],
  ])('%s opens the incoming Book, once (#426)', async (_, press) => {
    const s = await openBook();
    await s.key('ArrowDown');
    await s.run(100);
    expect(s.switching()).toBe(true);
    await press(s);
    await s.settle();
    onBook(s, 1, 2);
    await s.run(1000); // time for a second Turn, were there one
    onBook(s, 1, 2);
  });

  test('a press is dropped by a Switch after it: no Book opens that nobody pressed (#426)', async () => {
    const s = await openBook();
    for (const key of ['ArrowDown', 'ArrowRight', 'ArrowDown']) await s.key(key);
    await s.settle();
    await s.run(1000);
    onBook(s, 2);
  });

  test('four quick steps go four Books on, round the Shelf, and the Book there Turns (#426)', async () => {
    const s = await openBook();
    for (let i = 0; i < 4; i++) await s.key('ArrowDown');
    await s.settle();
    onBook(s, 1);
    await s.key('ArrowRight');
    expect(s.counter()).toBe(`2 / ${LAST}`);
  });

  test('two quick ↓, then a press on the dot of the Book the drum turns to: it ends on that Book (#432)', async () => {
    const s = await openBook();
    await s.key('ArrowDown');
    await s.key('ArrowDown');
    await s.click(s.dots()[1]!);
    await s.settle();
    onBook(s, 1);
  });

  const momentum = (n: number, v: number) => Array.from({ length: n }, (_, i) => Math.round(v * 0.93 ** i));
  test.each([
    ['while the drum turns', 2],
    ['during the momentum of the swipe down', 20],
  ])(
    'after closing a Book and a wheel swipe down to a closed one, the first swipe left opens it, once, %s',
    async (_, tail) => {
      const s = await openBook();
      await turnTo(s, 2);
      await s.wheel([[-60, 0]]);
      await s.settle();
      onBookClosed(s);
      await s.run(500);
      await s.wheel([
        ...[4, 18, 45, 80, ...momentum(tail, 90)].map((dy) => [0, dy] as const),
        // one swipe left, with 170 px of momentum, where 40 Turn a Page
        ...[4, 12, 24, 26, 18, ...momentum(40, 14)].map((dx) => [dx, 0] as const),
      ]);
      await s.settle();
      onBook(s, 1, 2);
    },
  );
  const onBookClosed = (s: Screen) => expect([s.title(), s.counter()]).toEqual(['Title 1', `1 / ${LAST}`]);
});

test('a drag held near the middle whose release is lost ends as the mouse moves with no button, and the next Switch works (#426)', async () => {
  const s = await openBook();
  await s.drag(
    [
      [600, 700],
      [600, 420],
    ],
    false,
  );
  await s.run(1000);
  expect([s.switching(), s.title()]).toEqual([true, 'Title 1']); // nothing has ended the drag yet
  await s.pointer('move', 700, 300, { buttons: 0 });
  await s.settle();
  onBook(s, 1); // past the threshold: it goes on to the next Book
  await s.key('ArrowDown');
  await s.settle();
  onBook(s, 2);
});

describe("the drum has the two Books' edges as far apart as two sides of a cube, in every frame (#455)", () => {
  /** Where the point (`x`, `y`) of a face's box shows, down the screen, by the CSS transform `css`. */
  const seenAt = (css: string, x: number, y: number) => {
    let p = [x, y, 0, 1] as [number, number, number, number];
    if (css === 'none') return y;
    for (const [, name, args] of [...css.matchAll(/(\w+)\(([^)]*)\)/g)].reverse()) {
      const [a, b = 0] = args!.split(',').map(parseFloat) as [number, number?];
      const [px, py, pz, w] = p;
      const [sin, cos] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
      if (name === 'translate') p = [px + a * w, py + b * w, pz, w];
      else if (name === 'translateZ') p = [px, py, pz + a * w, w];
      else if (name === 'scale') p = [px * a, py * a, pz, w];
      else if (name === 'rotateX') p = [px, py * cos - pz * sin, py * sin + pz * cos, w];
      else if (name === 'perspective') p = [px, py, pz, w - pz / a];
      else throw new Error(`unknown transform ${name}`);
    }
    return p[1] / p[3];
  };
  /** The gap between two closed Books on a cube as high as the screen, each `margin` short of its edges, seen from 2.26 heights away. */
  const edgeGap = (turn: number, margin: number, height: number) => {
    const half = height / 2;
    const seen = (y: number, quarters: number) => {
      const [sin, cos] = [Math.sin((quarters * Math.PI) / 2), Math.cos((quarters * Math.PI) / 2)];
      return ((y * cos - half * sin) * 2.26 * height) / (2.26 * height - (y * sin + half * cos - half));
    };
    return seen(margin - half, turn - 1) - seen(half - margin, turn);
  };

  test.each(
    (['Cover', 'Back cover'] as const).flatMap((side) => (['up', 'down'] as const).map((way) => [way, side] as const)),
  )('a slow drag %s from a Book closed on its %s, springing back too', async (way, side) => {
    const s = await openBook({ start: 1 });
    if (side === 'Back cover') await turnTo(s, LAST);
    const books = { from: 1, to: way === 'up' ? 2 : 0 };
    const lay = { ...front(s).querySelector('.face-cover')!.style };
    const down = way === 'down';
    const seen: { turn: number; off: number }[] = [];
    /** The edges that meet, with the faces turned by `from` and `to`. */
    const measure = (from: string, to: string) => {
      const edge = (name: 'from' | 'to', css: string, bottom: boolean) => {
        const { left, top, width, height } = face(s, books[name]).querySelector('.face-cover')!.style;
        const [x, y] = [parseFloat(left!) + parseFloat(width!) / 2, parseFloat(top!)];
        return seenAt(css, x, y + (bottom ? parseFloat(height!) : 0));
      };
      const gap = down
        ? edge('from', from, false) - edge('to', to, true)
        : edge('to', to, false) - edge('from', from, true);
      const turn = Math.abs(Number(/rotateX\((-?[\d.e-]+)deg\)/.exec(from)![1])) / 90;
      const margin = parseFloat(lay.top!) + bookBox(DESKTOP).y;
      seen.push({ turn, off: Math.abs(gap - edgeGap(turn, margin, DESKTOP.h)) });
    };
    const at = down ? 200 : 640;
    await s.pointer('down', 600, at);
    for (const moved of [40, 80, 160, 240, 200, 120]) {
      await s.pointer('move', 600, down ? at + moved : at - moved);
      await s.run(16);
      const [from, to] = [face(s, books.from).style, face(s, books.to).style];
      if (from.opacity === '1' && to.opacity === '1') measure(from.transform!, to.transform!);
    }
    await s.run(300);
    await s.pointer('move', 600, down ? at + 120 : at - 120);
    await s.pointer('up', 600, down ? at + 120 : at - 120);
    // the whole way back, as the browser was given it
    const [from, to] = [books.from, books.to].map((i) => face(s, i).animations.at(-1)!.frames) as [
      Keyframe[],
      Keyframe[],
    ];
    expect(from.length).toBeGreaterThan(20);
    from.forEach((f, i) => {
      if (f.opacity === 1 && to[i]!.opacity === 1) measure(String(f.transform), String(to[i]!.transform));
    });
    expect(seen.length).toBeGreaterThan(8);
    expect(Math.max(...seen.map((e) => e.turn))).toBeGreaterThan(0.3);
    expect(seen.filter((e) => e.off >= 1)).toEqual([]);
    await s.settle();
    onBook(s, 1, side === 'Cover' ? 1 : LAST);
    expect(front(s).querySelector('.face-cover')!.style).toEqual(lay);
  });
});

test('the Cover, first Spread, Back cover and Pastedown of the neighbouring Books load ahead, in one copy each; the rest of a Book after the Switch', async () => {
  const s = await openBook();
  await s.run(3000);
  /** The names of the pictures asked for of Book `i`, once for each copy. */
  const asked = (i: number) =>
    [...new Set([...pictures, ...fetched])]
      .flatMap(
        (address) =>
          address
            .match(/^\/books\/([^/]+)\/(\w+)-\d+\.webp$/)
            ?.slice(1, 3)
            .join() ?? [],
      )
      .flatMap((one) => (one.startsWith(`${s.shelf[i]!.slug},`) ? [one.split(',')[1]!] : []))
      .sort();
  const ahead = ['back', 'cover', 'page1', 'page2', 'pastedown'];
  expect(asked(1)).toEqual(ahead);
  expect(asked(2)).toEqual(ahead); // the last Book is before the first (#406)
  await s.key('ArrowDown');
  await s.settle();
  await s.run(3000);
  const pages = Array.from({ length: PAGES }, (_, n) => `page${n + 1}`);
  expect(asked(1)).toEqual(['back', 'cover', 'pastedown', ...pages].sort());
  expect(asked(2)).toEqual(ahead); // still a neighbour
});

describe('the counter', () => {
  test('counts one Page at a time in a small window, Spreads on wide screens', async () => {
    const small = await openBook({ screen: SMALL });
    expect([small.counter(), small.spoken()]).toEqual([`1 / ${PAGES + 3}`, `Page 1 of ${PAGES + 3}`]);
    await small.screen(DESKTOP);
    await small.settle();
    expect([small.counter(), small.spoken()]).toEqual([`1 / ${LAST}`, `Spread 1 of ${LAST}`]);
  });

  test('follows the click on the Cover and each one on › and ‹, before the Sheet lands', async () => {
    const s = await openBook();
    for (const [press, n] of [
      [() => s.tap(700, 400), 2],
      [() => s.click(s.turnButton('next')), 3],
      [() => s.click(s.turnButton('prev')), 2],
    ] as const) {
      await press();
      expect([s.counter(), s.turning()]).toEqual([`${n} / ${LAST}`, true]);
    }
  });

  test.each(['ru', 'be', 'pl', 'en'] as const)(
    '%s: counts the Back cover, and screen readers hear its name; nothing comes after it (#425)',
    async (language) => {
      const s = await openBook({ language });
      await turnTo(s, LAST);
      expect(s.spoken()).toBe(s.texts.backCover);
      expect(s.turnButton('next').getAttribute('aria-disabled')).toBe('true');
      await s.key('ArrowRight');
      expect([s.counter(), s.turning()]).toEqual([`${LAST} / ${LAST}`, false]);
    },
  );
});

test('turning onto the End card shows it before the Sheet lands; closing the Book disables ›, turning back enables it again', async () => {
  const s = await openBook();
  await turnTo(s, END - 1);
  const now = () => [endCard(s), s.turnButton('next').getAttribute('aria-disabled'), s.turning()];
  await s.click(s.turnButton('next'));
  expect(now()).toEqual(['false', 'false', true]);
  await s.settle();
  await s.click(s.turnButton('next'));
  expect(now()).toEqual(['true', 'true', true]);
  await s.settle();
  await s.tap(500, 400); // the closed Back cover
  expect(now()).toEqual(['false', 'false', true]);
});

test('one Page shown: a drag from its middle past the middle Turns, a short one springs back (#69)', async () => {
  const s = await openBook({ screen: SMALL });
  await turnTo(s, 2, PAGES + 3);
  const across = (from: number, to: number) =>
    s.drag([
      [4 + 382 * from, 420],
      [4 + 382 * to, 420],
    ]);
  await across(0.6, 0.1);
  expect(s.counter()).toBe(`3 / ${PAGES + 3}`);
  await s.settle();
  await across(0.6, 0.55);
  expect(s.turning()).toBe(true); // it moved
  await s.settle();
  expect(s.counter()).toBe(`3 / ${PAGES + 3}`);
});

describe('reduced motion', () => {
  /** The sizes the End card's own transform gives the Book, on every frame till it lies still; and how many frames. */
  const watch = async (s: Screen, act: () => Promise<void>) => {
    const sizes = new Set<string>();
    let frames = 0;
    const look = () => {
      const size = /scale\(([\d.]+)/.exec(s.find('.end-card')?.parentElement?.style.transform ?? '')?.[1];
      if (size) sizes.add(size);
    };
    await act();
    look();
    await s.until(
      () => !s.turning(),
      () => (frames++, look()),
    );
    return { frames, sizes: sizes.size };
  };

  test.each([
    ['390×844', SMALL, PAGES + 3],
    ['1280×800', DESKTOP, LAST],
  ])('at %s the Book is open, or closed, at once, with no zoom', async (_, screen, last) => {
    const s = await openBook({ screen: { ...screen, reduce: true } });
    for (const [key, n] of [
      ['ArrowRight', 2],
      ['ArrowLeft', 1],
    ] as const) {
      expect((await watch(s, () => s.key(key))).frames).toBeLessThanOrEqual(2);
      expect(s.counter()).toBe(`${n} / ${last}`);
    }
    await turnTo(s, last - 1, last);
    const closing = await watch(s, () => s.key('ArrowRight'));
    expect(closing.frames).toBeLessThanOrEqual(2);
    expect(closing.sizes).toBeLessThanOrEqual(1);
    expect(s.counter()).toBe(`${last} / ${last}`);
    // and without the wish for less motion it does move
    await s.screen({ reduce: false });
    await s.settle();
    const opening = await watch(s, () => s.key('ArrowLeft'));
    expect(opening.frames).toBeGreaterThan(20);
    expect(opening.sizes).toBeGreaterThan(10);
  });
});

describe('the Back cover opens under a drag (#456)', () => {
  const follows = async (s: Screen) => {
    await s.drag(
      [
        [380, 400],
        [560, 400],
      ],
      false,
    );
    const moves = s.turning();
    await s.drag(
      [
        [560, 400],
        [380, 400],
      ],
      true,
    );
    await s.settle();
    expect(s.counter()).toBe(`${LAST} / ${LAST}`);
    return moves;
  };

  test('though a Page near it came in only after the Visitor was there', async () => {
    let come!: () => void;
    held.set(`/page${PAGES - 1}-`, new Promise((yes) => (come = yes)));
    const s = await openBook();
    await turnTo(s, END - 1);
    for (const n of [END, LAST]) {
      await s.key('ArrowRight');
      await s.until(() => s.counter() === `${n} / ${LAST}`); // a Turn does not wait for the picture for good
      await s.settle();
    }
    expect(s.turning()).toBe(false);
    come();
    await s.run(500);
    expect(await follows(s)).toBe(true);
  });

  test('after reduced motion is switched off there', async () => {
    const s = await openBook({ screen: { reduce: true } });
    await turnTo(s, LAST);
    await s.run(500);
    expect(await follows(s)).toBe(true);
    await s.screen({ reduce: false });
    await s.run(500);
    expect(await follows(s)).toBe(true);
  });
});

describe('turning the phone (#460)', () => {
  const upright = { w: 390, h: 844, coarse: true };
  const sideways = { w: 844, h: 390, coarse: true };
  /** A tap on the right of the screen Turns; the counter is then as `text`. */
  const next = async (s: Screen, { w, h }: { w: number; h: number }, text: string) => {
    await s.pointer('down', w * 0.8, h * 0.3, { pointerType: 'touch' });
    await s.pointer('up', w * 0.8, h * 0.3, { pointerType: 'touch' });
    await s.settle();
    expect(s.phoneCounter()).toBe(text);
  };
  const turnPhone = async (s: Screen, to: typeof upright) => {
    await s.screen(to);
    await s.settle();
    await s.run(500); // its new curl draws
  };

  test('either way, keeps the printed Page', async () => {
    const s = await openBook({ screen: upright });
    await s.run(500);
    for (const n of [2, 3, 4, 5]) await next(s, upright, `Page ${n} of ${PAGES}`);
    await turnPhone(s, sideways);
    expect(s.phoneCounter()).toBe(`Spread 3 of ${PAGES / 2}`); // Pages 5 and 6
    await turnPhone(s, upright);
    expect(s.phoneCounter()).toBe(`Page 5 of ${PAGES}`);
    // a Turn held sideways is kept too: the left Page of the Spread it shows
    await turnPhone(s, sideways);
    await next(s, sideways, `Spread 4 of ${PAGES / 2}`);
    await turnPhone(s, upright);
    expect(s.phoneCounter()).toBe(`Page 7 of ${PAGES}`);
  });

  test('on the second part of a wide Page shows that Page whole, then its second part again', async () => {
    const halves = [
      { from: 0, to: 0.5 },
      { from: 0.5, to: 1 },
    ];
    const s = await openBook({
      start: 2,
      screen: upright,
      change: ({ pages }) => ({ pages: pages.map((p, i) => (i === 1 ? { ...p, crops: halves } : p)) }),
    });
    await s.run(500);
    await next(s, upright, `Page 2 of ${PAGES}, part 1 of 2`);
    await next(s, upright, `Page 2 of ${PAGES}, part 2 of 2`);
    await turnPhone(s, sideways);
    expect(s.phoneCounter()).toBe(`Page 2 of ${PAGES}`);
    await turnPhone(s, upright);
    expect(s.phoneCounter()).toBe(`Page 2 of ${PAGES}, part 2 of 2`);
  });
});

describe('a phone shows its own set of Pages (#512)', () => {
  const upright = { w: 390, h: 844, coarse: true };
  const sideways = { w: 844, h: 390, coarse: true };
  const skip = { from: 0, to: 1, skip: true as const };
  /** Each Page's text is its number; these printed ones are marked to skip. */
  const skipping =
    (...skipped: number[]) =>
    ({ pages }: Book) => ({
      pages: pages.map((p, i) => ({
        ...p,
        alt: { en: `picture ${i + 1}` },
        ...(skipped.includes(i + 1) && { crops: [skip] }),
      })),
    });
  const read = (s: Screen) => s.host.querySelectorAll('.page-texts p').map((p) => p.textContent);
  const step = async (s: Screen, key = 'ArrowRight') => {
    await s.key(key);
    await s.settle();
  };

  test('upright: opens on the first one, counts and reads only its own, and the End card follows the last', async () => {
    const s = await openBook({ screen: upright, change: skipping(1, 2, 5, 10) });
    await s.run(500);
    const seen = [];
    for (let i = 0; i < 7; i++) {
      seen.push([s.phoneCounter(), ...read(s)]);
      await step(s);
    }
    expect(seen).toEqual([
      ...[3, 4, 6, 7, 8, 9].map((page, i) => [`Page ${i + 1} of 6`, `picture ${page}`]),
      [s.texts.endTitle],
    ]);
    await step(s, 'ArrowLeft');
    expect(read(s)).toEqual(['picture 9']);
  });

  test('a Page with one of its two Crops left out is one Page, read there', async () => {
    const [left, right] = [
      { from: 0, to: 0.5, skip: true as const },
      { from: 0.5, to: 1 },
    ];
    const s = await openBook({
      start: 2,
      screen: upright,
      change: ({ pages }) => ({
        pages: pages.map((p, i) => ({
          ...p,
          alt: { en: `picture ${i + 1}` },
          ...(i === 1 && { crops: [left, right] }),
        })),
      }),
    });
    await s.run(500);
    await step(s);
    expect([s.phoneCounter(), ...read(s)]).toEqual([`Page 2 of ${PAGES}`, 'picture 2']);
  });

  test('turning the phone stays on the Page, or goes to the next one it shows', async () => {
    const s = await openBook({ screen: upright, change: skipping(2, 5) });
    await s.run(500);
    const turnPhone = async (to: typeof upright) => {
      await s.screen(to);
      await s.settle();
      await s.run(500);
    };
    await step(s); // Page 3
    await turnPhone(sideways);
    expect([s.phoneCounter(), ...read(s)]).toEqual(['Spread 2 of 5', 'picture 3', 'picture 4']);
    await turnPhone(upright);
    expect(read(s)).toEqual(['picture 3']);
    await turnPhone(sideways);
    await step(s); // Pages 5 and 6, whole
    expect(read(s)).toEqual(['picture 5', 'picture 6']);
    await turnPhone(upright);
    expect(read(s)).toEqual(['picture 6']);
  });

  test.each([
    ['skipped with its whole Spread', [1, 2]],
    ['shown', [2]],
  ])('sideways the endpaper’s first half lies beside the End card: its Page %s', async (_, skipped) => {
    const s = await openBook({
      screen: sideways,
      change: (book) => ({ ...skipping(...skipped)(book), pastedown: book.pages[1] }),
    });
    await s.run(500);
    expect(read(s)).toEqual(skipped.includes(1) ? ['picture 3', 'picture 4'] : ['picture 1', 'picture 2']);
    while (s.phoneCounter() !== s.texts.endTitle) await step(s);
    expect(read(s)).toEqual(['picture 1']);
    expect(onCanvas().some((address) => address.includes('/page1-'))).toBe(true);
  });

  test('upright the End card lies on Page 1, already here, where the Book has one endpaper', async () => {
    const s = await openBook({ screen: upright, change: (book) => ({ ...book, pastedown: book.pages[1] }) });
    while (s.phoneCounter() !== s.texts.endTitle) await step(s);
    const behind = [...s.host.querySelectorAll('.end-page .phone-copy img')].map((img) => img.getAttribute('src'));
    expect(behind).not.toEqual([]);
    expect(behind.every((address) => address!.includes('/page1-'))).toBe(true);
  });

  test.each([
    ['a desktop', DESKTOP, '.end-pastedown'],
    ['a phone held sideways', sideways, '.end-page .phone-copy img'],
  ])(
    '%s: quick Turns to the End card show the first Spread’s right Page behind it, already here',
    async (_, screen, img) => {
      const s = await openBook({ screen, change: (book) => ({ ...book, pastedown: book.pages[1] }) });
      const fetchedBefore = () => [...fetched].filter((address) => address.includes('/page2-'));
      const here = fetchedBefore();
      for (let i = 0; i <= LAST; i++) await s.key('ArrowRight'); // never lies still
      const behind = [...s.host.querySelectorAll(`.end-card ${img}`)].map((el) => el.getAttribute('src'));
      expect(behind).toHaveLength(1);
      expect(here).toContain(behind[0]);
    },
  );

  test('a desktop shows every Page, also after a window as narrow as a phone’s', async () => {
    const s = await openBook({ change: skipping(1, 2, 5) });
    await step(s);
    expect([s.counter(), ...read(s)]).toEqual([`2 / ${LAST}`, 'picture 1', 'picture 2']);
    await s.screen(upright);
    await s.settle();
    await s.run(500);
    expect(s.phoneCounter()).toBe('Page 1 of 7'); // Page 3
    await s.screen(DESKTOP);
    await s.settle();
    await s.run(500);
    expect(read(s)).toContain('picture 3');
  });
});

test('a visit by a Book’s address has no Opening: no View Transition, no Shelf Cover, and the Cover does not Turn by itself (#161)', async () => {
  const start = vi.fn();
  Object.assign(document, { startViewTransition: start });
  onTestFinished(() => void Object.assign(document, { startViewTransition: undefined }));
  const s = await openBook();
  await s.run(3000);
  onBook(s, 0);
  expect(s.find('.book-closed')).toBeNull();
  expect(start).not.toHaveBeenCalled();
});

describe('a picture that fails to load (#450)', () => {
  /** Makes the pictures with `part` in their address fail until `comes` is called. */
  const failing = (part: string) => {
    const no = Promise.reject(new Error('404'));
    no.catch(() => {});
    held.set(part, no);
    return () => held.delete(part);
  };
  /** Which of the Book's own pictures the curl draws, by name; a blur's starts with `data:`. */
  const drawn = (s: Screen) => {
    const own = (address: string) => address.replace(`${s.shelf[0]!.slug}/`, '').replace('/books/', '');
    return [...new Set(onCanvas().map(own))];
  };

  test('one Page shown: its blur lies over the End card in its place, and it comes in once the browser is online', async () => {
    const comes = failing('/page1-');
    const s = await openBook({ screen: SMALL });
    await turnTo(s, 2, PAGES + 3);
    expect(drawn(s)).toContain('data:page1');
    await s.run(1500);
    expect(drawn(s)).toContain('data:page1');
    comes();
    await s.send(null, 'online');
    await s.run(3000); // once the hint's corner lies still
    expect(drawn(s)).toContain('page1-1024.webp');
    expect(drawn(s)).not.toContain('data:page1');
  });

  test('the Book closes on the Back cover’s blur at once, and the picture comes in once the browser is online', async () => {
    const comes = failing('/back-');
    const s = await openBook();
    await turnTo(s, END);
    await s.key('ArrowRight');
    expect([s.counter(), s.turning()]).toEqual([`${LAST} / ${LAST}`, true]); // it waits for nothing
    await s.settle();
    expect(drawn(s)).toContain('data:back');
    comes();
    await s.send(null, 'online');
    await s.run(500);
    expect(drawn(s)).toContain('back-1024.webp');
    expect(drawn(s)).not.toContain('data:back');
  });
});

test('a window made larger loads larger copies of the Pages; made small again, it shows the small ones it has', async () => {
  const small = { w: 800, h: 600, reduce: true };
  const s = await openBook({ screen: small });
  await s.run(3000);
  const had = new Set<string>();
  const sizeOf = (address: string) => /-(\d+)\.webp$/.exec(address)![1];
  /**
   * The sizes of this Book's copies asked for since the last time and never before: the browser keeps those it had, and the
   * still image under the canvas goes back to them. Of the Pastedown's copies the browser picks one itself.
   */
  const sizes = () => {
    const own = [...pictures, ...fetched].filter(
      (a) => a.startsWith(`/books/${s.shelf[0]!.slug}/`) && !a.includes('/pastedown-'),
    );
    const since = own.filter((address) => !had.has(address));
    for (const address of since) had.add(address);
    return new Set(since.map(sizeOf));
  };
  const shown = () => new Set(onCanvas().map(sizeOf));
  await turnTo(s, 2);
  await s.run(3000);
  expect([sizes(), shown()]).toEqual([new Set(['1024']), new Set(['1024'])]);
  await s.screen({ w: 2560, h: 1440 });
  await s.run(3000);
  expect([sizes(), shown()]).toEqual([new Set(['2048']), new Set(['2048'])]);
  await s.screen(small);
  await s.run(3000);
  expect([sizes(), shown()]).toEqual([new Set(), new Set(['1024'])]);
});
