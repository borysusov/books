import { expect, test, type Page } from './test';
import { afterPause, landed, liesStill, pressAt, wheelSwipe } from './cube';
import { hydrated } from './hydrated';
import { stepAt, steps } from './stored';

// A Switch never opens or closes a Book: each lies as its reader left it (#426). The Books in Shelf order, left closed on
// the Back cover, open, and closed on the Cover, so once round the Shelf goes from each kind to each other one.
const books = ['placeholder-one', 'placeholder-two', 'placeholder-three'] as const;
const left = [steps, () => 2, () => 1] as const;
const path = (i: number) => `/en/books/${books[i]}`;
/** The counter of Book `i` as it was left. */
const lies = (i: number) => stepAt(left[i]!(path(i)), path(i));

test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });

// `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
const counter = (page: Page) => page.locator('.book-counter:visible');

/**
 * Every text the counter shows from now until a cube has come and gone and 30 frames after it, so also a Book that opens
 * or closes once it has landed.
 */
const sampleCounters = async (page: Page) => {
  await page.evaluate(() => {
    (window as unknown as { seen: Promise<string[]> }).seen = new Promise<string[]>((done) => {
      const texts = new Set<string>();
      let had = false;
      let after = 0;
      const frame = () => {
        const cube = !!document.querySelector('.cube');
        had ||= cube;
        const shown = [...document.querySelectorAll('.book-counter')].find((c) => c.checkVisibility());
        texts.add(shown?.querySelector('[aria-hidden]')?.textContent ?? '');
        if (had && !cube) after++;
        if (after > 30) done([...texts]);
        else requestAnimationFrame(frame);
      };
      frame();
    });
  });
  // the watch has begun: a key may overtake an evaluate that is not awaited
  return () => page.evaluate(() => (window as unknown as { seen: Promise<string[]> }).seen);
};

/** A hand's swipe: every other event leans further sideways than down, the sum of them down (`dir` 1) or up. */
const crooked = (dir: 1 | -1) =>
  [3, 9, 20, 26, 18, 9, 4, 2].map((v, i) => [i % 2 ? -v * 1.5 : v * 0.2, dir * v] as const);

for (const [how, go] of [
  ['crooked wheel swipes', (page: Page, dir: 1 | -1) => wheelSwipe(page, crooked(dir), afterPause())],
  ['↓ and ↑', (page: Page, dir: 1 | -1) => page.keyboard.press(dir > 0 ? 'ArrowDown' : 'ArrowUp')],
  [
    'mouse drags',
    async (page: Page, dir: 1 | -1) => {
      const move = await pressAt(page, 0.5, 0.5 + 0.3 * dir);
      await move(0.45, 0.5);
      await move(0.35, 0.5 - 0.3 * dir); // drifting sideways
      await page.mouse.up();
    },
  ],
] as const)
  test(`round the Shelf and back by ${how}, a Book closed on its Cover, an open one and one closed on its Back cover each stay as they were left (#426)`, async ({
    page,
  }) => {
    test.slow(); // six animated Switches in CI's software WebGL
    await page.goto(path(0));
    await hydrated(page);
    await expect(counter(page)).toContainText('1 /', { timeout: 15_000 });
    for (const i of books.keys()) {
      if (i > 0) await page.keyboard.press('ArrowDown');
      await expect(page).toHaveURL(path(i));
      await landed(page);
      for (let n = 1; n <= left[i]!(path(i)); n++) {
        if (n > 1) await page.keyboard.press('ArrowRight');
        await expect(counter(page)).toContainText(stepAt(n, path(i)));
      }
    }
    await page.keyboard.press('ArrowDown'); // back on the first
    await expect(counter(page)).toContainText(lies(0));
    await landed(page);

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    let at = 0;
    for (const dir of [1, 1, 1, -1, -1, -1] as const) {
      const to = (at + dir + books.length) % books.length;
      await test.step(`${books[at]} to ${books[to]}`, async () => {
        await liesStill(page);
        const seen = await sampleCounters(page);
        await go(page, dir);
        // the Book it leaves, till the cube comes, then the one it brings: nothing else on any frame
        expect(await seen()).toEqual([lies(at), lies(to)]);
        await expect(page).toHaveURL(path(to));
      });
      at = to;
    }
  });
