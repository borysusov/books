import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import { counter, visit } from './book';
import { closedBook, closedPlaces, visible } from './closed-book';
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
// a unit test (frame.test.ts, "bookPlaces") has every size, Book and side; this one is left for what only a real layout
// tells: the room the site gives the Book is the screen's, and what reaches past it is cut off, not scrolled to (#489)
test('a landscape Book, closed on its Cover, fills the height less the margin at every size, is not stretched, is cut only at the sides alike, and nothing scrolls @release', async ({
  page,
}) => {
  test.slow(); // eleven sizes, in CI's software WebGL
  await plainPictures(page);
  await open(page, three, setups[0]!);
  for (const viewport of setups) {
    await test.step(`${viewport.width}×${viewport.height}`, async () => {
      await page.setViewportSize(viewport);
      await frames(page);
      await frames(page); // a new layout: a Page or a Spread
      const { large } = await closedPlaces(page, three, 'cover', await viewOf(page, three));
      await expect.poll(() => closedBook(page)).toEqual(large);
      await expect.poll(() => drawn(page)).toEqual(visible(page, large));

      const margin = Math.max(16, 0.04 * viewport.height);
      expect(large.y).toBeGreaterThanOrEqual(Math.floor(margin));
      expect(viewport.height - large.height - 2 * margin).toBeLessThan(1);
      expect(Math.abs(large.x + large.width / 2 - viewport.width / 2), 'in the middle').toBeLessThanOrEqual(0.5);
      const { w, h } = stored(three).cover;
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
  test(`no control lies under the closed Book or outside the screen on ${size}: one that fades shows on it under a keyboard's focus @release`, async ({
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

  test(`every control works while the Book is closed and large, on ${size} @release`, async ({ page }) => {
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
