import { expect, test, type Page } from '@playwright/test';
import { endonyms, siteLocales } from '../src/i18n/routing';
import { hydrated } from './hydrated';

const button = (page: Page) => page.getByRole('button', { name: /: / });
const choose = async (page: Page, locale: (typeof siteLocales)[number]) => {
  await button(page).click();
  await page.getByRole('menuitem', { name: endonyms[locale], exact: true }).click();
};

test('the switcher offers the four endonyms, is at least 44×44 and sits top right', async ({ page }) => {
  await page.goto('/ru');
  await hydrated(page);
  await button(page).click();
  await expect(page.getByRole('menuitem')).toHaveText(siteLocales.map((l) => endonyms[l]));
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
      await hydrated(page);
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

test('the switcher is a keyboard menu: Enter/Space open, arrows move without navigating, Esc returns focus', async ({ page }) => {
  await page.goto('/en');
  await hydrated(page);
  await page.keyboard.press('Tab');
  await expect(button(page)).toBeFocused();
  await page.keyboard.press('Enter');
  const item = (locale: (typeof siteLocales)[number]) => page.getByRole('menuitem', { name: endonyms[locale], exact: true });
  await expect(item('ru')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item('be')).toBeFocused();
  await expect(page).toHaveURL('/en');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(button(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(item('ru')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(item('pl')).toBeFocused();
  await expect(page).toHaveURL('/en');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/pl');
  await expect(page.getByRole('menu')).toBeHidden();
});

for (const locale of [...siteLocales, 'en-XA']) {
  for (const width of [390, 1280]) {
    test(`${locale} at ${width} px: the button and every language fit, unclipped and on screen`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/${locale}`);
      await hydrated(page);
      await button(page).click();
      await expect(page.getByRole('menu')).toBeVisible();
      for (const el of [button(page), ...(await page.getByRole('menuitem').all())]) {
        const fits = await el.evaluate((e) => {
          const r = e.getBoundingClientRect();
          return e.scrollWidth <= e.clientWidth && r.left >= 0 && r.right <= window.innerWidth;
        });
        expect(fits).toBe(true);
      }
    });
  }
}

for (const screen of ['', '/books/placeholder-one']) {
  test(`switching en → pl → en on ${screen || 'the home screen'} closes the menu at once and never shows it again`, async ({ page }) => {
    await page.goto(`/en${screen}`);
    await hydrated(page);
    // after each pick, until the menu is opened again, note every frame in which a menu is on screen
    // from each pick until the next click, note every frame in which a menu is on screen
    await page.evaluate(() => {
      const seen: string[] = [];
      let watching = false;
      Object.assign(window, { seen });
      document.addEventListener('click', (e) => (watching = !!(e.target as Element).closest('[role=menuitem]')), true);
      requestAnimationFrame(function frame() {
        const menu = [...document.querySelectorAll('[role=menu]')].find((m) =>
          m.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
        );
        if (watching && menu) seen.push(`${location.pathname} ${getComputedStyle(menu).opacity}`);
        requestAnimationFrame(frame);
      });
    });
    await choose(page, 'pl');
    await expect(page).toHaveURL(`/pl${screen}`);
    await hydrated(page);
    await choose(page, 'en');
    await expect(page).toHaveURL(`/en${screen}`);
    // no menu left anywhere, the Screens Next keeps hidden included
    await expect(page.locator('[role=menu]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  });
}
