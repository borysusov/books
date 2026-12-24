import { expect, test } from './test';
import en from '../messages/en.json' with { type: 'json' };
import { hydrated } from './hydrated';
import { stepAt } from './stored';

const one = '/en/books/placeholder-one';
const two = '/en/books/placeholder-two';
const titles = ['Книга-заглушка', 'Кніга-заглушка', 'Ещё одна заглушка'];

test('two quick ↓, then a press on the dot of the Book the cube turns to: it ends on that Book (#432)', async ({
  page,
}) => {
  test.slow(); // an animated Switch in CI's software WebGL
  await page.setViewportSize({ width: 1280, height: 800 }); // a phone shows no dots (#211)
  await page.goto(one);
  await hydrated(page);
  // `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
  const counter = page.locator('.book-counter:visible');
  await expect(counter).toContainText('1 /', { timeout: 15_000 });
  const dots = page.getByRole('navigation', { name: en.Book.books }).getByRole('button');
  const heading = page.getByRole('heading', { level: 1 }).locator('visible=true');

  // all three in one task of the page: however slow the machine, the cube cannot settle between them
  await dots.nth(1).evaluate((dot: HTMLElement) => {
    for (let i = 0; i < 2; i++)
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    dot.click();
  });
  // the Title comes with the cube, so from here on a hidden cube is one that has gone
  await expect(heading).toHaveText(titles[1]!);
  await expect(page.locator('.cube')).toBeHidden({ timeout: 40_000 });

  await expect(heading).toHaveText(titles[1]!);
  await expect(page).toHaveTitle(titles[1]!);
  await expect(page).toHaveURL(two);
  await expect(counter).toContainText(stepAt(1, two));
  for (const [i, title] of titles.entries()) {
    await expect(dots.nth(i)).toHaveAccessibleName(title);
    await expect(dots.nth(i)).toHaveAttribute('aria-current', i === 1 ? 'true' : 'false');
  }
});
