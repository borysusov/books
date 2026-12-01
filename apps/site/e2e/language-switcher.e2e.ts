import { expect, test, type Page } from '@playwright/test';
import { endonyms, siteLocales } from '../src/i18n/routing';

const button = (page: Page) => page.getByRole('button', { name: /: / });
const choose = async (page: Page, locale: (typeof siteLocales)[number]) => {
  await button(page).click();
  await page.getByRole('link', { name: endonyms[locale], exact: true }).click();
};

test('the switcher offers the four endonyms, is at least 44×44 and sits top right', async ({ page }) => {
  await page.goto('/ru');
  await button(page).click();
  await expect(page.locator('.language-menu a')).toHaveText(siteLocales.map((l) => endonyms[l]));
  const box = (await button(page).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.x + box.width).toBeGreaterThan(page.viewportSize()!.width - 40);
  expect(box.y).toBeLessThan(40);
});

for (const from of siteLocales) {
  for (const to of siteLocales.filter((l) => l !== from)) {
    test(`switching ${from} → ${to} keeps the Screen and is remembered on the next bare /`, async ({ page, context }) => {
      await page.goto(`/${from}`);
      // in-memory state (the Book screen's current Page) must survive: no full reload
      await page.evaluate(() => Object.assign(window, { kept: true }));
      await choose(page, to);
      await expect(page).toHaveURL(`/${to}`);
      await expect(page.locator('html')).toHaveAttribute('lang', to);
      await expect(page.getByRole('button', { name: new RegExp(endonyms[to]) })).toBeVisible();
      expect(await page.evaluate(() => 'kept' in window)).toBe(true);
      expect((await context.cookies()).find((c) => c.name === 'NEXT_LOCALE')?.value).toBe(to);
      await page.goto('/');
      await expect(page).toHaveURL(`/${to}`);
    });
  }
}

test('the switcher is keyboard operable and arrow keys never navigate', async ({ page }) => {
  await page.goto('/en');
  await page.keyboard.press('Tab');
  await expect(button(page)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL('/en');
  await page.keyboard.press('Enter');
  await expect(page.locator('.language-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.language-menu')).toBeHidden();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab'); // into the menu: Русский, Беларуская, Polski
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/pl');
});
