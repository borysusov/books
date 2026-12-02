import { expect, test } from '@playwright/test';
import { sealData } from 'iron-session';
import { E2E_OWNER, E2E_SESSION_SECRET } from '../playwright.config';
import en from '../messages/en.json' with { type: 'json' };

// Edit mode writes the Draft of the placeholder store; every run types new text, so a run never depends on the last one.

test.beforeEach(async ({ page }) => {
  const sealed = await sealData({ email: E2E_OWNER, signedInAt: Date.now() }, { password: E2E_SESSION_SECRET, ttl: 30 * 24 * 60 * 60 });
  await page.context().addCookies([{ name: '__Host-owner', value: sealed, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }]);
});

test('the intro is edited in place: no layout shift, "Saved" on leaving it, kept on reload, not on the public home screen', async ({ page }) => {
  await page.goto('/en');
  const published = await page.locator('main > p').textContent();
  expect(published).toBeTruthy();

  await page.goto('/en/edit');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const intro = page.locator('main > p');
  await expect(intro).toBeVisible();
  const before = await intro.boundingBox();
  await intro.click();
  await expect(intro).toBeFocused();
  expect(await intro.boundingBox()).toEqual(before);

  const text = `Placeholder intro ${Date.now()}`;
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(intro).not.toBeFocused();
  await expect(page.getByRole('status')).toHaveText(en.Edit.saved);

  await page.reload();
  await expect(intro).toHaveText(text);
  await page.goto('/en');
  await expect(page.locator('main > p')).toHaveText(published!);
});

test('pasting formatted text inserts plain text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/en/edit');
  const intro = page.locator('main > p');
  await page.evaluate(() =>
    navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob(['<b style="color: red">Bold</b> <i>placeholder</i>'], { type: 'text/html' }),
        'text/plain': new Blob(['Bold placeholder'], { type: 'text/plain' }),
      }),
    ]),
  );
  await intro.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(intro).toHaveText('Bold placeholder');
  expect(await intro.evaluate((el) => el.innerHTML)).toBe('Bold placeholder');
  // settle the save, so it cannot land after the next test has read the Draft
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText(en.Edit.saved);
});

test('public Screens stay static: prerendered, never reading the session', async ({ request }) => {
  for (const path of ['/en', '/en/books/placeholder-one']) {
    const res = await request.get(path);
    expect(res.headers()['x-nextjs-prerender'], path).toMatch(/^1\b/);
  }
});
