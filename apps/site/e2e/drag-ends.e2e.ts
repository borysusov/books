import { expect, test, type Page } from './test';
import { landed, pressAt, readCube } from './cube';
import { hydrated } from './hydrated';

// The release of a mouse may never come (a system menu, another window). The cube must not wait for it for good: any sign
// that the button is up, or that the Visitor went on, ends the drag (#426).
const books = ['placeholder-one', 'placeholder-two', 'placeholder-three'].map((slug) => `/en/books/${slug}`);

test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });

const switching = (page: Page) => page.locator('.book-main[data-switching]');

for (const [how, end] of [
  ['a mouse move with no button', (page: Page) => page.mouse.move(700, 300)],
  ['a key', (page: Page) => page.keyboard.press('Shift')],
  ['a wheel event', (page: Page) => page.mouse.wheel(0, 3)],
] as const)
  test(`a drag held near the middle whose release is lost ends on ${how}, and the next Switch works (#426)`, async ({
    page,
  }) => {
    test.slow(); // animated Switches in CI's software WebGL
    await readCube(page);
    // first on the window, so before the viewer's own listener
    await page.addInitScript(() => {
      const w = window as unknown as { lost: number };
      w.lost = 0;
      window.addEventListener(
        'pointerup',
        (e) => {
          if (w.lost) return;
          w.lost++;
          e.stopImmediatePropagation();
        },
        { capture: true },
      );
    });
    await page.goto(books[0]!);
    await hydrated(page);
    await expect(page.locator('.book-counter:visible')).toContainText('1 /', { timeout: 15_000 });

    const move = await pressAt(page, 0.5, 0.8);
    await move(0.5, 0.35);
    const turn = () => page.evaluate(() => window.cubeTurn());
    await expect.poll(turn).toBeGreaterThan(0.4);
    const held = await turn();
    expect(held).toBeLessThan(0.5);
    await page.waitForTimeout(300); // held still: not a flick
    await page.mouse.up();
    expect(await page.evaluate(() => (window as unknown as { lost: number }).lost)).toBe(1);
    await expect(switching(page)).toHaveCount(1);
    expect(await turn(), 'nothing has ended the drag yet').toBe(held);

    await end(page);
    await expect(switching(page)).toHaveCount(0, { timeout: 45_000 });
    await landed(page);
    await expect(page).toHaveURL(books[1]!); // past the threshold: it goes on to the next Book

    await page.keyboard.press('ArrowDown');
    await expect(page).toHaveURL(books[2]!);
    await expect(switching(page)).toHaveCount(0, { timeout: 20_000 });
    await landed(page);
  });
