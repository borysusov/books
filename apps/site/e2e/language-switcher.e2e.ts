import { expect, test, type Page } from './test';
import { endonyms, siteLocales } from '../src/i18n/routing';
import { hydrated } from './hydrated';

const button = (page: Page) => page.getByRole('button', { name: /: / });
const choose = async (page: Page, locale: (typeof siteLocales)[number]) => {
  await button(page).click();
  await expect(page.getByRole('menu')).toHaveCSS('opacity', '1'); // it goes only once it has come in
  await page.getByRole('menuitem', { name: endonyms[locale], exact: true }).click();
};

test('switching en → pl keeps the Screen and is remembered on the next bare / @keep', async ({ page, context }) => {
  await page.goto('/en');
  await hydrated(page);
  // in-memory state (the Book screen's current Page) must survive: no full reload
  await page.evaluate(() => Object.assign(window, { kept: true }));
  await choose(page, 'pl');
  await expect(page).toHaveURL('/pl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await expect(page.getByRole('button', { name: new RegExp(endonyms.pl) })).toBeVisible();
  expect(await page.evaluate(() => 'kept' in window)).toBe(true);
  expect((await context.cookies()).find((c) => c.name === 'NEXT_LOCALE')?.value).toBe('pl');
  await page.goto('/');
  await expect(page).toHaveURL('/pl');
});

test('in every Site language and the pseudo-language, at 390 and 1280 px, the button and every language fit on screen @release', async ({
  page,
}) => {
  for (const locale of [...siteLocales, 'en-XA']) {
    for (const width of [390, 1280]) {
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
        expect(fits, `${locale} at ${width} px`).toBe(true);
      }
    }
  }
});

for (const screen of ['', '/books/placeholder-one']) {
  test(`switching en → pl → en on ${screen || 'the home screen'} closes the menu at once and never shows it again @release`, async ({
    page,
  }) => {
    await page.goto(`/en${screen}`);
    await hydrated(page);
    // from the frame after each pick until the next press, note every frame in which a menu is on screen
    await page.evaluate(() => {
      const seen: string[] = [];
      let watching = false;
      Object.assign(window, { seen });
      document.addEventListener('pointerdown', () => (watching = false), true);
      const pick = (e: MouseEvent) => {
        if (!(e.target as Element).closest('[role=menuitem]')) return;
        requestAnimationFrame(() => requestAnimationFrame(() => (watching = true)));
      };
      document.addEventListener('click', pick, true);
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

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 600, height: 800 }, // a small window that is no phone: the button shows its short code
])
  test(`the language button stays where it is as a Book opens, ${viewport.width}×${viewport.height} @release`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/en');
    await expect(button(page)).toBeVisible();
    const home = await button(page).boundingBox();
    await page.goto('/en/books/placeholder-one');
    await expect(button(page)).toBeVisible();
    expect(await button(page).boundingBox()).toEqual(home);
  });
