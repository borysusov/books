import { expect, test } from '@playwright/test';
import { sealData } from 'iron-session';
import { E2E_OWNER, E2E_SESSION_SECRET } from '../playwright.config';
import be from '../messages/be.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };

test('Edit mode without a session redirects to the sign-in route', async ({ request }) => {
  const res = await request.get('/be/edit', { maxRedirects: 0 });
  expect([res.status(), res.headers().location]).toEqual([307, '/be/sign-in']);
});

test('a forged session cookie gets past the proxy but not the Edit mode screen', async ({ page }) => {
  await page.setExtraHTTPHeaders({ cookie: '__Host-owner=forged' });
  await page.goto('/en/edit');
  await expect(page).toHaveURL(/\/en\/sign-in$/);
});

test('an Owner sees who is signed in, and Sign out clears the session and goes home in the Site language', async ({ page }) => {
  const sealed = await sealData({ email: E2E_OWNER, signedInAt: Date.now() }, { password: E2E_SESSION_SECRET, ttl: 30 * 24 * 60 * 60 });
  await page.context().addCookies([{ name: '__Host-owner', value: sealed, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }]);
  await page.goto('/be/edit');
  await expect(page.getByText(be.Edit.signedInAs.replace('{email}', E2E_OWNER))).toBeVisible();
  await page.getByRole('button', { name: be.Edit.signOut }).click();
  await expect(page).toHaveURL(/\/be$/);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain('__Host-owner');
  await page.goto('/be/edit');
  await expect(page).toHaveURL(/\/be\/sign-in$/);
});

test('a failed sign-in without a known Site language gets the message in the negotiated one', async ({ page, request }) => {
  const res = await request.get('/sign-in/failed', { headers: { 'accept-language': 'be' }, maxRedirects: 0 });
  expect([res.status(), res.headers().location]).toEqual([307, '/be/sign-in/failed']);
  await page.goto('/be/sign-in/failed');
  await expect(page.getByRole('heading')).toHaveText(be.SignIn.failed);
  await expect(page.getByRole('link', { name: be.SignIn.retry })).toHaveAttribute('href', '/be/sign-in');
});

const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };

for (const [locale, messages] of Object.entries({ en, be })) {
  for (const [size, viewport] of Object.entries(sizes)) {
    test(`not on the Allow-list: message in the Site language, noindex, link home (${locale}, ${size})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/${locale}/sign-in/denied`);
      await expect(page.getByRole('heading')).toHaveText(messages.SignIn.denied);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.getByRole('link', { name: messages.SignIn.home })).toHaveAttribute('href', `/${locale}`);
      await page.screenshot({ path: `test-results/screenshots/sign-in-denied-${locale}-${size}.png`, fullPage: true });
    });
  }
}
