import { expect, test } from '@playwright/test';
import be from '../messages/be.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };
import { signInAsOwner } from './owner';

// e2e has no Google client: a page load or a link prefetch of the sign-in route stops here, at its URL
test.beforeEach(async ({ page }) => {
  await page.route((url) => url.pathname.endsWith('/sign-in'), (route) => route.fulfill({ body: '' }));
});

test('Edit mode without a session redirects to the sign-in route', async ({ request }) => {
  const res = await request.get('/be/edit', { maxRedirects: 0 });
  expect([res.status(), res.headers().location]).toEqual([307, '/be/sign-in']);
});

test('a forged session cookie gets past the proxy but not the Edit mode screen', async ({ page }) => {
  await page.setExtraHTTPHeaders({ cookie: '__Host-owner=forged' });
  await page.goto('/en/edit');
  await expect(page).toHaveURL(/\/en\/sign-in$/);
});

// Sign out is in the edit bar's account menu: e2e/edit.e2e.ts
test('an Owner lands in Edit mode', async ({ page }) => {
  await signInAsOwner(page);
  await page.goto('/be/edit');
  await expect(page.getByText(be.Edit.title)).toBeVisible();
});

test('a failed sign-in without a known Site language gets the message in the negotiated one', async ({ page, request }) => {
  const res = await request.get('/sign-in/failed', { headers: { 'accept-language': 'be' }, maxRedirects: 0 });
  expect([res.status(), res.headers().location]).toEqual([307, '/be/sign-in/failed']);
  await page.goto('/be/sign-in/failed');
  await expect(page.getByRole('heading')).toHaveText(be.SignIn.failed);
  await expect(page.getByRole('link', { name: be.SignIn.retry })).toHaveAttribute('href', '/be/sign-in');
});

test('the failed sign-in screen starts no sign-in until "Try again" is clicked', async ({ page }) => {
  // the sign-in route starts a Google sign-in, and e2e has no Google client: count the requests, answer them here
  const signIns: string[] = [];
  await page.route('**/en/sign-in*', (route) => {
    signIns.push(route.request().url());
    return route.fulfill({ body: '' });
  });
  await page.goto('/en/sign-in/failed');
  await page.waitForLoadState('networkidle'); // a Link prefetches once hydrated and idle
  expect(signIns).toEqual([]);
  await page.getByRole('link', { name: en.SignIn.retry }).click();
  await expect.poll(() => signIns.length).toBe(1);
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
      await page.screenshot({ path: `screenshots/sign-in-denied-${locale}-${size}.png`, fullPage: true });
    });
  }
}

test('a production build ignores ?edit=1: no session, no Edit mode (#150)', async ({ page }) => {
  await page.goto('/en?edit=1');
  await expect(page).toHaveURL(/\/en\?edit=1$/);
  await expect(page.getByText(en.Edit.title)).toHaveCount(0);
  expect(await page.context().cookies()).not.toContainEqual(expect.objectContaining({ name: '__Host-owner' }));
});
