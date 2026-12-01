import { expect, test, type Page } from '@playwright/test';
import en from '../messages/en.json' with { type: 'json' };
import pl from '../messages/pl.json' with { type: 'json' };
import { E2E_CONTACT } from '../playwright.config';
import { endonyms } from '../src/i18n/routing';
import { hydrated } from './hydrated';

// The placeholder Books from `features/books/scripts/seed.ts`:
// placeholder-one: `single`, ru, Cover + 2 Pages; placeholder-two: `spread`, be, Cover + 4 Pages.
const one = '/en/books/placeholder-one';
const two = '/en/books/placeholder-two';
// Turns are instant (reduced motion) unless a test is about the animation: CI renders WebGL in software, where an
// animated Turn can outlast an assertion's timeout.
test.use({ reducedMotion: 'reduce' });

const sizes = { phone: { width: 390, height: 844 }, landscape: { width: 844, height: 390 }, desktop: { width: 1280, height: 800 } };

// `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
const counter = (page: Page) => page.locator('.book-counter:visible');
const next = (page: Page) => page.getByRole('button', { name: en.Book.next });
const prev = (page: Page) => page.getByRole('button', { name: en.Book.prev });
/** The Page (the right-hand one in a Spread): the End card under it has the same rect. */
const pageBox = async (page: Page) => (await page.locator('.end-card').boundingBox())!;

const open = async (page: Page, path: string, viewport = sizes.desktop) => {
  await page.setViewportSize(viewport);
  await page.goto(path);
  await hydrated(page);
  await expect(counter(page)).toContainText('1 /'); // the viewer reports once its pages are in
};

const drag = async (page: Page, from: number, to: number) => {
  const box = await pageBox(page);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * from, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to, y, { steps: 12 });
  // hold still before letting go, so the release is not a flick
  await page.waitForTimeout(300);
  await page.mouse.move(box.x + box.width * to, y);
  await page.mouse.up();
};

test('an unknown slug shows the not-found screen in the Site language', async ({ page }) => {
  expect((await page.goto('/pl/books/missing'))?.status()).toBe(404);
  await expect(page.getByRole('heading')).toHaveText(pl.NotFound.title);
});

test('the top bar, the Title rows and the Book; nothing scrolls, every control is at least 44×44', async ({ page }) => {
  await open(page, one, sizes.phone);
  await expect(page).toHaveTitle('Книга-заглушка');
  await expect(page.getByRole('link', { name: en.Book.back })).toHaveAttribute('href', '/en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Книга-заглушка');
  await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'ru');
  await expect(page.getByText('Placeholder Book 1')).toBeVisible();
  await expect(page.getByText('In Russian')).toBeVisible();
  for (const control of await page.locator('header :is(a, button):visible, .book-turns button').all()) {
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height), await control.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(44);
  }
  for (const viewport of Object.values(sizes)) {
    await page.setViewportSize(viewport);
    const [w, h] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
    expect([w, h]).toEqual([viewport.width, viewport.height]);
  }
});

test('under 500 px tall the Title rows go and ‹ › sit over the sides of the Book', async ({ page }) => {
  await open(page, one, sizes.landscape);
  await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
  const view = (await page.locator('.book-view').boundingBox())!;
  const [p, n] = [(await prev(page).boundingBox())!, (await next(page).boundingBox())!];
  expect(p.x).toBeLessThan(view.x + 10);
  expect(n.x + n.width).toBeGreaterThan(view.x + view.width - 10);
  expect(p.y).toBeGreaterThan(view.y);
});

test('one Page on phones, a Spread on wide screens; a `single` Book is always one Page', async ({ page }) => {
  await open(page, two, sizes.phone);
  await expect(counter(page)).toHaveText(/^1 \/ 5/);
  await open(page, two);
  await expect(counter(page)).toHaveText(/^1 \/ 3Spread 1 of 3$/);
  await open(page, one);
  await expect(counter(page)).toHaveText(/^1 \/ 3/);
});

test('the Turn buttons count Pages, announce them and stop at the End card', async ({ page }) => {
  await open(page, one);
  await expect(prev(page)).toBeDisabled();
  await expect(counter(page)).toHaveAttribute('aria-live', 'polite');
  await next(page).click();
  await expect(counter(page)).toHaveText('2 / 3Page 2 of 3');
  await next(page).click();
  await next(page).click();
  await expect(page.locator('.book-counter')).toHaveText(en.Book.endTitle); // screen readers only, so not `:visible`
  await expect(next(page)).toBeDisabled();
  await expect(next(page)).toBeFocused(); // still focusable, so keyboard users are not dropped out of the controls
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('.end-card')).toContainText(en.Book.endBody);
  await prev(page).click();
  await expect(counter(page)).toContainText('3 / 3');
});

test('the End card offers an e-mail naming the Book, ≥ 44×44 and reachable by keyboard', async ({ page }) => {
  await open(page, one);
  const mail = page.getByRole('link', { name: en.Book.contact });
  await expect(mail).toHaveCount(0); // hidden under the Pages until the end
  for (let i = 0; i < 3; i++) await next(page).click();
  const subject = encodeURIComponent(en.Book.contactSubject.replace('{title}', 'Книга-заглушка'));
  await expect(mail).toHaveAttribute('href', `mailto:${E2E_CONTACT}?subject=${subject}`);
  const box = (await mail.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Shift+Tab'); // from › to ‹
  await page.keyboard.press('Shift+Tab');
  await expect(mail).toBeFocused();
  // a click reaches the link through the viewer's drag handling (mailto: itself would leave the browser)
  await mail.evaluate((a) => a.addEventListener('click', (e) => { e.preventDefault(); a.dataset.clicked = ''; }));
  await mail.click();
  await expect(mail).toHaveAttribute('data-clicked');
});

test('arrow keys Turn', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText('2 / 3');
  await page.keyboard.press('ArrowLeft');
  await expect(counter(page)).toContainText('1 / 3');
});

test('a drag past the middle Turns, a short drag springs back', async ({ page }) => {
  test.slow(); // two animated drags in CI's software WebGL: 20–28 s of the default 30 s
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await drag(page, 0.9, 0.7);
  await page.waitForTimeout(2000); // let the spring settle, slowly in CI
  await expect(counter(page)).toContainText('1 / 3');
  await drag(page, 0.9, 0.1);
  await expect(counter(page)).toContainText('2 / 3', { timeout: 20_000 });
});

test('reduced motion: a Turn is an instant change', async ({ page }) => {
  await open(page, one);
  await next(page).click();
  await page.waitForTimeout(100);
  const canvas = page.locator('.book-view canvas');
  const a = await canvas.screenshot();
  await page.waitForTimeout(100);
  expect((await canvas.screenshot()).equals(a)).toBe(true); // nothing moves any more
  await expect(counter(page)).toContainText('2 / 3');
});

test('the language switcher keeps the Book and the current Page', async ({ page }) => {
  await open(page, one);
  await next(page).click();
  await expect(counter(page)).toContainText('2 / 3');
  await page.getByRole('button', { name: /: / }).click();
  await page.getByRole('menuitem', { name: endonyms.pl, exact: true }).click();
  await expect(page).toHaveURL('/pl/books/placeholder-one');
  await expect(counter(page)).toContainText('2 / 3');
  await expect(page.getByText('Po rosyjsku')).toBeVisible();
});

test('ⓘ opens the description in a sheet; a missing language falls back to English, tagged as such', async ({ page }) => {
  await open(page, '/pl/books/placeholder-one');
  await page.getByRole('button', { name: pl.Book.info }).click();
  const sheet = page.getByRole('dialog', { name: 'Книга-заглушка' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('A placeholder Book for development.')).toHaveAttribute('lang', 'en');
  // keys while the sheet is open do not Turn, wherever focus is (it moves in a frame after the sheet opens)
  await sheet.press('ArrowRight');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('ArrowRight');
  // a Turn would show within a few frames (reduced motion)
  await page.evaluate(() => new Promise((r) => { let n = 5; const f = () => (--n ? requestAnimationFrame(f) : setTimeout(r)); requestAnimationFrame(f); }));
  await expect(counter(page)).toContainText('1 / 3');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA']) {
  for (const [size, viewport] of Object.entries(sizes)) {
    test(`Book screen screenshot: ${locale}, ${size}`, async ({ page }) => {
      await open(page, `/${locale}/books/placeholder-two`, viewport);
      await page.screenshot({ path: `test-results/screenshots/book-${locale}-${size}.png` });
    });
  }
}
