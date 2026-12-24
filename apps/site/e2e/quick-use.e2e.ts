import { expect, test, type Page } from './test';
import { landed } from './cube';
import { hydrated } from './hydrated';
import { stepAt } from './stored';

// A reader does not wait for the cube: what they press while it turns counts (#426).
const path = (n: 'one' | 'two' | 'three') => `/en/books/placeholder-${n}`;

test.use({ viewport: { width: 1280, height: 800 } });

// `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
const counter = (page: Page) => page.locator('.book-counter:visible');

const start = async (page: Page) => {
  await page.goto(path('one'));
  await hydrated(page);
  await expect(counter(page)).toContainText('1 /', { timeout: 15_000 });
};

for (const [how, press] of [
  ['a click on the Book', (page: Page) => page.mouse.click(700, 400)],
  ['→', (page: Page) => page.keyboard.press('ArrowRight')],
  [
    'the next arrow',
    async (page: Page) => {
      const at = (await page.locator('.book-turns:visible button').last().boundingBox())!;
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
    },
  ],
] as const)
  test(`${how} while the cube turns opens the incoming Book, once (#426)`, async ({ page }) => {
    test.slow(); // a Switch and a Turn in CI's software WebGL
    await start(page);
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.cube')).toBeAttached();
    await press(page);
    await expect(page).toHaveURL(path('two'));
    await landed(page);
    await expect(counter(page)).toContainText(stepAt(2, path('two')), { timeout: 20_000 });
    await page.waitForTimeout(1000); // time for a second Turn, were there one
    await expect(counter(page)).toContainText(stepAt(2, path('two')));
  });

test('a press during the cube is dropped by a Switch after it: no Book opens that nobody pressed (#426)', async ({
  page,
}) => {
  test.slow();
  await start(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL(path('three'), { timeout: 20_000 });
  await landed(page);
  await page.waitForTimeout(1000);
  await expect(counter(page)).toContainText(stepAt(1, path('three')));
});

test('four quick steps go four Books on, round the Shelf, and the Book there Turns (#426)', async ({ page }) => {
  test.slow();
  await start(page);
  await page.evaluate(() => {
    for (let i = 0; i < 4; i++) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  });
  await landed(page);
  await expect(page).toHaveURL(path('two'), { timeout: 20_000 });
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(2, path('two')), { timeout: 20_000 });
});
