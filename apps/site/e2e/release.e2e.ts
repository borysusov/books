import { siteLocales } from '../src/i18n/routing';
import { counter } from './book';
import { expect, test } from './test';

// On the release build only (#365): every public Screen from its plain files
test.skip(!process.env.E2E_RELEASE, 'the release build only');

test('the home screen and every Book load from plain files, with their images, in each Site language @keep', async ({
  page,
}) => {
  test.slow(); // every Book in four languages, in CI's software WebGL
  const failed: string[] = [];
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  for (const locale of siteLocales)
    await test.step(locale, async () => {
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
        await expect(counter(page)).toContainText('1 /', { timeout: 15_000 });
      }
    });
  expect(failed).toEqual([]);
});
