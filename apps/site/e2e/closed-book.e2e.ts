import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import { BOARD } from '@books/page-curl/frame';
import { E2E_GPU } from '../playwright.config';
import { counter, visit } from './book';
import { closedBook, closedPlaces, openBackCover, openCover, pageBox, visible } from './closed-book';
import { frames, pixels, plainPictures, type Outline } from './pixels';
import { endStep, stepAt, steps, stored } from './stored';

// A closed Book is large (#426): as high as the screen less a margin, in the middle, and it moves to its place as it opens.
const one = '/en/books/placeholder-one'; // a portrait Book
const two = '/en/books/placeholder-two';
const three = '/en/books/placeholder-three'; // a landscape one
// Turns are instant unless a test is about the motion: CI renders WebGL in software
test.use({ reducedMotion: 'reduce' });

const phone = { width: 390, height: 844 };
const phoneOnItsSide = { width: 844, height: 390 };
const desktop = { width: 1280, height: 800 };
/** Every setup in the ticket's table. */
const setups = [
  { width: 320, height: 568 },
  phone,
  { width: 430, height: 932 },
  phoneOnItsSide,
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  desktop,
  { width: 1440, height: 900 },
  { width: 1512, height: 860 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1080 },
];

type View = 'spread' | 'page';
type Size = { width: number; height: number };

const next = (page: Page) => page.getByRole('button', { name: en.Book.next, exact: true });
const prev = (page: Page) => page.getByRole('button', { name: en.Book.prev, exact: true });

const open = async (page: Page, path: string, viewport: Size) => {
  await page.setViewportSize(viewport);
  await visit(page, path);
};
/** What the Book shows now, a Page or a Spread, from its counter. */
const viewOf = async (page: Page, path: string): Promise<View> =>
  (await counter(page).textContent())!.includes(`/ ${steps(path, 'page')}`) ? 'page' : 'spread';
/** To the End card by keys, one at a time: a key during a Turn is dropped. */
const toEnd = async (page: Page, path: string, view: View) => {
  for (let n = 2; n <= endStep(path, view); n++) {
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(n, path, view));
  }
};
/** To the End card with the Turns animated: the clicks queue. */
const turnToEnd = async (page: Page, path: string, view: View) => {
  await openCover(page);
  for (let n = 3; n <= endStep(path, view); n++) await next(page).click();
  await expect(counter(page)).toContainText(stepAt(endStep(path, view), path, view), { timeout: 30_000 });
  await atRest(page);
};
/** No Sheet is in flight: the still image is under the canvas again. */
const atRest = async (page: Page) => {
  await expect(page.locator('.book-still, .book-closed').first()).toBeVisible({ timeout: 20_000 });
  await frames(page);
};

/** Where the Book is on the picture, the canvas and all, from the px that are not the background, down and across the middle. */
const drawn = async (page: Page): Promise<Outline> => {
  const { width, height } = page.viewportSize()!;
  const hide = await page.addStyleTag({
    content: ':is(.book-bar, .book-titles, .book-turns, .book-dots) { visibility: hidden !important }',
  });
  await frames(page);
  const bare = (await pixels(page, { x: 2, y: 2, width: 1, height: 1 }))[0]![0]!; // the background: a corner
  const down = (await pixels(page, { x: width / 2, y: 0, width: 1, height })).map((row) => row[0]!);
  const across = (await pixels(page, { x: 0, y: height / 2, width, height: 1 }))[0]!;
  await hide.evaluate((style) => (style as Element).remove());
  const book = (c: number[]) => c.some((v, ch) => Math.abs(v - bare[ch]!) > 0.02);
  const [x, y] = [across.findIndex(book), down.findIndex(book)];
  return { x, y, width: across.findLastIndex(book) + 1 - x, height: down.findLastIndex(book) + 1 - y };
};
/** What shows across and down the middle of the screen. */
const middle = async (page: Page) => {
  const { width, height } = page.viewportSize()!;
  const across = await pixels(page, { x: 0, y: height / 2, width, height: 1 });
  return [...across, ...(await pixels(page, { x: width / 2, y: 0, width: 1, height }))].flat();
};
/** The Book stands otherwise: more than a step or two of a soft shadow's colour. */
const moved = (a: number[][], b: number[][]) => a.some((c, i) => c.some((v, ch) => Math.abs(v - b[i]![ch]!) > 0.02));

/** The open Book's outline: its Board round the Pages; one Page has none at its spine. */
const openPlace = async (page: Page, view: View): Promise<Outline> => {
  const p = await pageBox(page);
  const b = Math.floor(BOARD * p.width);
  const x = view === 'spread' ? p.x - p.width - b : p.x;
  return { x, y: p.y - b, width: p.x + p.width + b - x, height: p.height + 2 * b };
};

for (const [name, path] of [
  ['a portrait Book', one],
  ['a landscape Book', three],
] as const)
  for (const side of ['cover', 'backCover'] as const)
    test(`${name}, closed on its ${side === 'cover' ? 'Cover' : 'Back cover'}, fills the height less the margin at every size, is not stretched, is cut only at the sides alike, and nothing scrolls`, async ({
      page,
    }) => {
      test.slow(); // eleven sizes, in CI's software WebGL
      await plainPictures(page);
      await open(page, path, setups[0]!);
      if (side === 'backCover') {
        await toEnd(page, path, 'page');
        await page.keyboard.press('ArrowRight');
        await expect(counter(page)).toContainText(stepAt(steps(path, 'page'), path, 'page'));
      }
      for (const viewport of setups) {
        await test.step(`${viewport.width}×${viewport.height}`, async () => {
          await page.setViewportSize(viewport);
          await frames(page);
          await frames(page); // a new layout: a Page or a Spread
          const view = await viewOf(page, path);
          const { large } = await closedPlaces(page, path, side, view);
          await expect.poll(() => closedBook(page)).toEqual(large);
          await expect.poll(() => drawn(page)).toEqual(visible(page, large));

          const margin = Math.max(16, 0.04 * viewport.height);
          expect(large.y).toBeGreaterThanOrEqual(Math.floor(margin));
          expect(viewport.height - large.height - 2 * margin).toBeLessThan(1);
          expect(Math.abs(large.x + large.width / 2 - viewport.width / 2), 'in the middle').toBeLessThanOrEqual(0.5);
          const { w, h } = stored(path)[side]!;
          expect(Math.abs(large.width / large.height / (w / h) - 1), 'not stretched').toBeLessThan(0.015);

          const scroll = await page.evaluate(() =>
            [document.documentElement, document.querySelector('.book-screen:not([hidden])')!].map((e) => [
              e.scrollWidth - e.clientWidth,
              e.scrollHeight - e.clientHeight,
              e.scrollLeft,
              e.scrollTop,
            ]),
          );
          expect(scroll[0], 'the page').toEqual([0, 0, 0, 0]);
          expect(scroll[1]!.slice(2), 'the Book screen').toEqual([0, 0]);
        });
      }
    });

for (const [size, viewport, view] of [
  ['a phone', phone, 'page'],
  ['a phone on its side', phoneOnItsSide, 'page'],
  ['a desktop', desktop, 'spread'],
] as const) {
  test(`no control lies under the closed Book or outside the screen on ${size}: one that fades shows on it under a keyboard's focus`, async ({
    page,
  }) => {
    test.slow(); // CI's software WebGL
    for (const path of [one, three]) {
      await open(page, path, viewport);
      for (const closed of ['Cover', 'Back cover']) {
        if (closed === 'Back cover') await toEnd(page, path, view);
        await page.keyboard.press(closed === 'Cover' ? 'Shift' : 'ArrowRight'); // a key: a control focused next shows its ring
        const at = closed === 'Cover' ? 1 : steps(path, view);
        await expect(counter(page)).toContainText(stepAt(at, path, view));
        const shown = page.locator('.book-screen :is(a, button):visible:not(.end-card *)');
        // back, ⓘ, the language menu, ‹ and ›; the dots. Polled: the still image's End card goes as the back Board lands
        await expect(shown).toHaveCount(5 + 3, { timeout: 20_000 });
        const controls = await shown.all();
        let faded = 0;
        for (const control of controls) {
          const name = `${closed}, ${(await control.getAttribute('aria-label')) ?? (await control.innerText())}`;
          const shows = () => control.evaluate((e) => e.checkVisibility({ opacityProperty: true }));
          if (!(await shows())) {
            faded++;
            await control.focus();
            expect(await shows(), `${name}: focused`).toBe(true);
          }
          await expect(control, name).toBeInViewport({ ratio: 1 });
          const onTop = await control.evaluate((e) => {
            const r = e.getBoundingClientRect();
            return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          });
          expect(onTop, `${name}: on top`).toBe(true);
          await control.evaluate((e) => (e as HTMLElement).blur()); // it showed its neighbour too
        }
        expect(faded, 'on a phone all of them stay').toBe(view === 'page' ? 0 : 2);
      }
    }
  });

  test(`every control works while the Book is closed and large, on ${size}`, async ({ page }) => {
    await open(page, one, viewport);
    await page.getByRole('button', { name: en.Book.info }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.locator('.book-bar').getByRole('button', { name: /: / }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    // on a desktop ‹ and › fade under the Book, and work by keyboard
    const press = (button: typeof next) => (view === 'page' ? button(page).click() : button(page).press('Enter'));
    await press(next);
    await expect(counter(page)).toContainText(stepAt(2, one, view));
    await page.keyboard.press('ArrowLeft');
    await expect(counter(page)).toContainText(stepAt(1, one, view));
    await toEnd(page, one, view);
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(steps(one, view), one, view));
    await press(prev);
    await expect(counter(page)).toContainText(stepAt(endStep(one, view), one, view));
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(steps(one, view), one, view));
    await page.locator('.book-dots button').nth(1).click();
    await expect(page).toHaveURL(two);
    await page.getByRole('link', { name: en.Book.back }).click();
    await expect(page).toHaveURL('/en');
  });
}

for (const [size, viewport, turned, view] of [
  ['a phone, then on its side', phone, phoneOnItsSide, 'page'],
  ['a desktop, then a smaller window', desktop, { width: 1024, height: 768 }, 'spread'],
] as const)
  for (const [name, path] of [
    ['a portrait Book', one],
    ['a landscape Book', three],
  ] as const)
    test(`opening and closing end exactly where the open and the closed Book stand: ${name}, ${size}`, async ({
      page,
    }) => {
      test.slow(); // animated Turns in CI's software WebGL
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await plainPictures(page);
      await open(page, path, viewport);
      const places = async (where: string, expected: () => Promise<Outline>) => {
        await atRest(page);
        for (const to of [viewport, turned, viewport]) {
          await page.setViewportSize(to);
          await expect
            .poll(
              async () => {
                const [at, place] = [await drawn(page), await expected()];
                return JSON.stringify(at) === JSON.stringify(place) ? 'in its place' : { at, place };
              },
              { message: `${where}, ${to.width}×${to.height}` },
            )
            .toBe('in its place');
        }
      };
      const closed = (side: 'cover' | 'backCover') => async () =>
        visible(page, (await closedPlaces(page, path, side, view)).large);
      await openCover(page);
      await expect(counter(page)).toContainText(stepAt(2, path, view));
      await places('opened', () => openPlace(page, view));
      await page.keyboard.press('ArrowLeft');
      await expect(counter(page)).toContainText(stepAt(1, path, view));
      await places('closed on the Cover', closed('cover'));
      await turnToEnd(page, path, view);
      await next(page).click();
      await expect(counter(page)).toContainText(stepAt(steps(path, view), path, view));
      await places('closed on the Back cover', closed('backCover'));
      await openBackCover(page);
      await expect(counter(page)).toContainText(stepAt(endStep(path, view), path, view));
      await places('open at the End card', () => openPlace(page, view));
    });

for (const [size, viewport, view] of [
  ['a phone', phone, 'page'],
  ['a desktop', desktop, 'spread'],
] as const) {
  test(`a drag let go before half-way brings the closed Book back to where it was, on ${size}`, async ({ page }) => {
    test.slow(); // held drags in CI's software WebGL
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await plainPictures(page);
    await open(page, one, viewport);
    const travel = (await pageBox(page)).width * 0.3;
    /** Drags `dir` (-1: to the left) from the outer side of the closed Book, holds it still, lets go. */
    const pull = async (side: 'cover' | 'backCover', dir: 1 | -1) => {
      const { large } = await closedPlaces(page, one, side, view);
      await atRest(page);
      expect(await drawn(page)).toEqual(visible(page, large));
      const { x, width, y, height } = visible(page, large);
      const [from, middle] = [dir < 0 ? x + width * 0.9 : x + width * 0.1, y + height / 2];
      await page.mouse.move(from, middle);
      await page.mouse.down();
      await page.mouse.move(from + dir * travel, middle, { steps: 3 });
      await page.waitForTimeout(300); // held still: not a flick
      expect(await drawn(page), 'it moves with the finger').not.toEqual(visible(page, large));
      await page.mouse.move(from + dir * travel, middle);
      await page.mouse.up();
      await atRest(page);
      await expect.poll(() => drawn(page)).toEqual(visible(page, large));
    };
    await pull('cover', -1);
    await expect(counter(page)).toContainText(stepAt(1, one, view));
    await turnToEnd(page, one, view);
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(steps(one, view), one, view));
    await pull('backCover', 1);
    await expect(counter(page)).toContainText(stepAt(steps(one, view), one, view));
  });

  for (const side of ['cover', 'backCover'] as const)
    test(`a press anywhere catches the Book as it falls back to its ${side === 'cover' ? 'Cover' : 'Back cover'}, and a drag from there moves that Board only, on ${size} (#456)`, async ({
      page,
    }) => {
      test.slow(); // held drags in CI's software WebGL
      await plainPictures(page);
      await open(page, one, viewport);
      if (side === 'backCover') {
        await toEnd(page, one, view);
        await page.keyboard.press('ArrowRight');
      }
      const closed = side === 'cover' ? 1 : steps(one, view);
      await expect(counter(page)).toContainText(stepAt(closed, one, view));
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const width = (await pageBox(page)).width;
      const large = visible(page, (await closedPlaces(page, one, side, view)).large);
      const dir = side === 'cover' ? -1 : 1; // the way that opens it
      const start = side === 'cover' ? large.x + large.width * 0.9 : large.x + large.width * 0.1;
      const y = large.y + large.height / 2;
      let caught = 0;
      await atRest(page);
      const rest = await middle(page);
      // each press takes several screenshots, seconds each in CI's software WebGL: one press there, the unit test has all
      const presses = E2E_GPU ? [0.3, 0.6, 0.8] : [0.6];
      for (const at of presses) {
        await atRest(page);
        await page.mouse.move(start, y);
        await page.mouse.down();
        await page.mouse.move(start + dir * width * 0.3, y, { steps: 3 });
        await page.waitForTimeout(300); // held still: not a flick
        await page.mouse.move(start + dir * width * 0.3, y);
        await page.mouse.up();
        const x = large.x + large.width * at;
        await page.mouse.move(x, y);
        await page.mouse.down(); // as it falls back
        await page.waitForTimeout(500); // held still: not a tap
        const held = await middle(page);
        await page.waitForTimeout(300);
        expect(moved(await middle(page), held), `pressed at ${at}, it moves on`).toBe(false);
        // CI's software drawing may be back at rest by the second press, which then proves less
        if (moved(held, rest)) {
          caught++;
          await page.mouse.move(x + dir * width * 0.06, y, { steps: 3 });
          await expect.poll(async () => moved(await middle(page), held), 'the caught Board follows').toBe(true);
          await expect(counter(page)).toContainText(stepAt(closed, one, view));
          await page.waitForTimeout(300);
          await page.mouse.move(x - dir * width * 0.05, y);
        }
        await page.waitForTimeout(300);
        await page.mouse.up();
        await atRest(page);
        await expect(counter(page)).toContainText(stepAt(closed, one, view));
        await expect.poll(() => drawn(page)).toEqual(large);
      }
      if (E2E_GPU) expect(caught, 'the Book was on its way each time').toBe(presses.length);
    });

  test(`a second press while the Book closes does not make it jump, on ${size}`, async ({ page }) => {
    test.slow(); // held drags in CI's software WebGL
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, one, viewport);
    await turnToEnd(page, one, view);
    /** The End card's own transform follows the back Board: how large the Book is now, and how far that Board is over. */
    await page.evaluate(() => {
      type Pose = { size: number; angle: number };
      const pose = (): Pose | null => {
        const card = [...document.querySelectorAll<HTMLElement>('.book-view *')].find((e) =>
          e.style.transform.includes('perspective'),
        );
        const [, size, angle] = /scale\(([\d.]+).*rotateY\((-?[\d.e-]+)rad/.exec(card?.style.transform ?? '') ?? [];
        return size ? { size: Number(size), angle: Number(angle) } : null;
      };
      const w = window as unknown as { presses: [Pose | null, Pose | null][] };
      w.presses = [];
      window.addEventListener(
        'pointerdown',
        () => {
          const before = pose();
          requestAnimationFrame(() => requestAnimationFrame(() => w.presses.push([before, pose()])));
        },
        { capture: true },
      );
    });
    const p = await pageBox(page);
    const y = p.y + p.height * 0.06; // on the End card's art, clear of its contact row
    await page.mouse.move(p.x + p.width * 0.95, y); // and it stays on the right half: on a phone the left one Turns back
    await page.mouse.down();
    await page.mouse.move(p.x + p.width * 0.6, y, { steps: 3 });
    await page.waitForTimeout(300); // held still: not a flick
    await page.mouse.move(p.x + p.width * 0.6, y);
    await page.mouse.up();
    await page.mouse.down(); // as it springs back
    await page.waitForTimeout(500); // held still: not a tap
    const presses = await page.evaluate(
      () => (window as unknown as { presses: ({ size: number; angle: number } | null)[][] }).presses,
    );
    const [before, after] = presses.at(-1)!;
    // CI's software drawing may be back at rest by the second press, which then proves less
    if (!E2E_GPU && (before?.size ?? 1) <= 1.005) return void (await page.mouse.up());
    expect(before, 'the Book is on its way').not.toBeNull();
    expect(before!.size).toBeGreaterThan(1.005);
    // pressed within about 1% of its way from rest, the Book goes to rest: no transform, so its own size, and flat
    const { size: held, angle } = after ?? { size: 1, angle: 0 };
    expect(Math.abs(held - before!.size), 'its size').toBeLessThan(0.01);
    expect(Math.abs(angle - before!.angle), 'its Board').toBeLessThan(0.05);
    await page.mouse.up();
    await atRest(page);
    await expect(counter(page)).toContainText(stepAt(endStep(one, view), one, view));
  });

  test(`reduced motion: the Book is open, or closed, at once, with no zoom, on ${size}`, async ({ page }) => {
    await plainPictures(page);
    await open(page, one, viewport);
    // every size the Book has on any frame while it closes at the end
    await page.evaluate(() => {
      const w = window as unknown as { sizes: number[] };
      w.sizes = [];
      const frame = () => {
        for (const e of document.querySelectorAll<HTMLElement>('.book-view [style*=perspective]'))
          w.sizes.push(Number(/scale\(([\d.]+)/.exec(e.style.transform)?.[1] ?? 1));
        requestAnimationFrame(frame);
      };
      frame();
    });
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(2, one, view));
    await frames(page);
    expect(await drawn(page)).toEqual(await openPlace(page, view)); // no wait: a zoom would still be on its way
    await page.keyboard.press('ArrowLeft');
    await expect(counter(page)).toContainText(stepAt(1, one, view));
    await frames(page);
    expect(await drawn(page)).toEqual(visible(page, (await closedPlaces(page, one, 'cover', view)).large));
    await toEnd(page, one, view);
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(steps(one, view), one, view));
    await frames(page);
    const { small, large } = await closedPlaces(page, one, 'backCover', view);
    expect(await drawn(page)).toEqual(visible(page, large));
    const sizes = await page.evaluate(() => (window as unknown as { sizes: number[] }).sizes);
    const zoomed = [...new Set(sizes.filter((s) => s !== 1))];
    expect(zoomed.length, `one size besides the open one: ${zoomed}`).toBeLessThanOrEqual(1);
    for (const s of zoomed) expect(Math.abs(s - large.height / small.height)).toBeLessThan(0.01);
  });
}

/** A drag on the closed Back cover lifts it, once what lies under it is ready: soon, and before any Turn made without it. */
const backCoverFollows = async (page: Page, view: View) => {
  const { x, y, width, height } = visible(page, await closedBook(page));
  const rest = await middle(page);
  const [from, to, at] = [x + width * 0.1, x + width * 0.4, y + height / 2];
  await expect(async () => {
    await page.mouse.move(from, at);
    await page.mouse.down();
    await page.mouse.move(to, at, { steps: 3 });
    const follows = moved(await middle(page), rest);
    await page.mouse.move(from, at); // back where it was
    await page.mouse.up();
    // a press that found it not ready opens the Book by itself seconds later: that is not the drag
    await expect(counter(page)).toContainText(stepAt(steps(one, view), one, view), { timeout: 500 });
    expect(follows, 'the Board follows').toBe(true);
  }).toPass({ timeout: 20_000 });
};
/** To the closed Back cover, by keys. */
const toBackCover = async (page: Page, view: View) => {
  await toEnd(page, one, view);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(steps(one, view), one, view), { timeout: 15_000 });
  await atRest(page);
};

test('the Back cover opens under a drag though a Page near it came in only after the Visitor was there (#456)', async ({
  page,
}) => {
  test.slow(); // held drags in CI's software WebGL
  await plainPictures(page);
  let come!: () => void;
  const late = new Promise<void>((yes) => (come = yes));
  const { hash } = stored(one).pages.at(-2)!; // the last one shows at the End card, and is drawn there
  await page.route(
    (url) => url.pathname.includes(hash),
    (route) => late.then(() => route.fallback()),
  );
  await open(page, one, desktop);
  await toBackCover(page, 'spread'); // the last Turn does not wait for the picture for good
  const came = page.waitForResponse((r) => r.url().includes(hash));
  come();
  await came;
  await backCoverFollows(page, 'spread');
});

test('the Back cover opens under a drag after reduced motion is switched off there (#456)', async ({ page }) => {
  test.slow(); // held drags in CI's software WebGL
  await plainPictures(page);
  await open(page, one, desktop);
  await toBackCover(page, 'spread');
  await backCoverFollows(page, 'spread'); // all is ready
  await page.emulateMedia({ reducedMotion: 'no-preference' }); // drops every texture (`setParams`)
  await atRest(page);
  await backCoverFollows(page, 'spread');
});

for (const from of ['no-preference', 'reduce'] as const)
  test(`a Turn is animated${from === 'reduce' ? ' again once reduced motion is switched off on an open Book' : ''}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: from });
    await open(page, one, desktop);
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(2, one));
    await atRest(page);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await frames(page);
    await page.evaluate(() => {
      const w = window as unknown as { inFlight: number };
      w.inFlight = 0;
      const frame = () => {
        if (!document.querySelector('.book-still')?.checkVisibility({ visibilityProperty: true })) w.inFlight++;
        requestAnimationFrame(frame);
      };
      frame();
    });
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(3, one));
    await page.waitForTimeout(500);
    await atRest(page);
    const inFlight = await page.evaluate(() => (window as unknown as { inFlight: number }).inFlight);
    // an instant Turn has 2; an animated one 3 on CI, which draws in software
    expect(inFlight, 'frames with a Sheet in flight').toBeGreaterThan(E2E_GPU ? 8 : 2);
  });
