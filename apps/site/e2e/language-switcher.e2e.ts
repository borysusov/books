import { expect, test } from '@playwright/test';
import { endonyms, siteLocales } from '../src/i18n/routing';

const switcher = (page: import('@playwright/test').Page) => page.getByRole('combobox');

test('the switcher offers the four endonyms, is at least 44×44 and sits top right', async ({ page }) => {
  await page.goto('/ru');
  await expect(switcher(page).locator('option')).toHaveText(siteLocales.map((l) => endonyms[l]!));
  const box = (await switcher(page).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeGreaterThan(page.viewportSize()!.width - 40);
  expect(box.y).toBeLessThan(40);
});

for (const from of siteLocales) {
  for (const to of siteLocales.filter((l) => l !== from)) {
    test(`switching ${from} → ${to} keeps the Screen and is remembered on the next bare /`, async ({ page, context }) => {
      await page.goto(`/${from}?page=3#x`);
      await switcher(page).selectOption(to);
      await expect(page).toHaveURL(`/${to}?page=3#x`);
      await expect(page.locator('html')).toHaveAttribute('lang', to);
      expect((await context.cookies()).find((c) => c.name === 'NEXT_LOCALE')?.value).toBe(to);
      await page.goto('/');
      await expect(page).toHaveURL(`/${to}`);
    });
  }
}

test('the switcher is keyboard operable', async ({ page }) => {
  await page.goto('/en');
  await page.keyboard.press('Tab');
  await expect(switcher(page)).toBeFocused();
  // a focused native select takes letters: jump to Polski
  await page.keyboard.press('p');
  await expect(page).toHaveURL('/pl');
});
