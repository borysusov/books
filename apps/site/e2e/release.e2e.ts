import { siteLocales } from '../src/i18n/routing';
import { expect, test } from './test';

// `pnpm e2e:release` only (#365): what the release build leaves out, and every public Screen from its plain files
test.skip(!process.env.E2E_RELEASE, 'the release build only');

test('the release build has no Edit mode, sign-in, api or lab route', async ({ page }) => {
  for (const path of ['/en/edit', '/en/edit/books/placeholder-one', '/en/sign-in', '/api/auth/callback', '/lab/viewer'])
    expect((await page.goto(path))?.status(), path).toBe(404);
});

for (const locale of siteLocales) {
  test(`${locale}: the home screen and every Book screen load from plain files, with their images`, async ({
    page,
  }) => {
    const failed: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) failed.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
    expect((await page.goto(`/${locale}`))?.status()).toBe(200);
    const books = await page
      .getByRole('list')
      .getByRole('link')
      .evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
    expect(books.length).toBeGreaterThan(0);
    // every Cover drawn: its copy came from the build's /books/… files
    for (const img of await page.locator('.shelf img').all()) await expect(img).toHaveJSProperty('complete', true);
    expect(
      await page
        .locator('.shelf img')
        .evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0)),
    ).toBe(true);
    for (const href of books) {
      expect((await page.goto(href))?.status(), href).toBe(200);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      // the viewer reports once its Pages are in
      await expect(page.locator('.book-counter:visible')).toContainText('1 /', { timeout: 15_000 });
    }
    expect(failed).toEqual([]);
  });
}
