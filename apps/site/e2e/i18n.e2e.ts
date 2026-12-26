import { expect, test } from './test';
import be from '../messages/be.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };
import pl from '../messages/pl.json' with { type: 'json' };
import ru from '../messages/ru.json' with { type: 'json' };

test('not-found follows the Site language; unprefixed 404s are English @release', async ({ page }) => {
  expect((await page.goto('/pl/missing'))?.status()).toBe(404);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await expect(page.getByRole('heading')).toHaveText(pl.NotFound.title);

  await expect(page).toHaveTitle(pl.NotFound.title);

  // a Book that is not there
  expect((await page.goto('/pl/books/missing'))?.status()).toBe(404);
  await expect(page).toHaveTitle(pl.NotFound.title);

  expect((await page.goto('/missing.txt'))?.status()).toBe(404);
  // ponytail: Next 16.4 + Cache Components resumes this 404 with an empty RSC payload, so the client shows Next's
  // built-in English 404 instead of `global-not-found.tsx`. Assert `en.NotFound.title` once that is fixed.
  await expect(page.getByRole('heading').first()).toHaveText(new RegExp(`${en.NotFound.title}|^404$`));
  // the same for its title; the release build, which Visitors get, always shows the page's own
  await expect(page).toHaveTitle(
    process.env.E2E_RELEASE ? en.NotFound.title : new RegExp(`${en.NotFound.title}|could not be found`),
  );
});

test('the home screen and its tab title show the site title, intro, © line and Podcasts link from the published document in each Site language @keep', async ({
  page,
}) => {
  // what the seed fills an empty store with (features/books/src/seed.ts); the pseudo-language reads the English
  const text = {
    ru: ['Книги', 'Иллюстрированные книги для детей.', '© Издательство · Автор', 'Подкасты ↗'],
    be: ['Кнігі', 'Ілюстраваныя кнігі для дзяцей.', '© Выдавецтва · Аўтар', 'Падкасты ↗'],
    pl: ['Książki', 'Ilustrowane książki dla dzieci.', '© Wydawnictwo · Autor', 'Podcasty ↗'],
    en: ['Books', 'Illustrated picture books for children.', '© Publisher · Author', 'Podcasts ↗'],
    'en-XA': ['Books', 'Illustrated picture books for children.', '© Publisher · Author', 'Podcasts ↗'],
  };
  const messages = { en, ru, be, pl };
  for (const [locale, [title, intro, copyright, podcasts]] of Object.entries(text)) {
    // said to a screen reader in place of the arrow (#436); the pseudo-language brackets the English
    const newTab = locale in messages ? messages[locale as keyof typeof messages].Link.newTab : /\(\[.+\]\)$/;
    const spoken = (label: string) => (typeof newTab === 'string' ? `${label.replace(' ↗', '')} (${newTab})` : newTab);
    await page.goto(`/${locale}`);
    await expect(page).toHaveTitle(title!);
    // the logo stands in its place: the site title is what a screen reader says for it (#408)
    await expect(page.getByRole('heading', { level: 1 }).getByRole('img')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(title!);
    await expect(page.getByText(intro!)).toBeVisible();
    await expect(page.getByText(copyright!)).toBeVisible();
    // the placeholder URL from features/books/scripts/placeholders.ts, in a new tab
    const link = page.locator('.podcasts a');
    await expect(link).toHaveAccessibleName(spoken(podcasts!));
    await expect(link).toHaveAttribute('href', 'https://example.com/podcasts');
    await expect(link).toHaveAttribute('target', '_blank');
    // the © line ends with the Instagram link, the same in every Site language, in a new tab (#394)
    await expect(page.locator('.home > footer')).toContainText(`${copyright} · Instagram ↗`);
    const instagram = page.locator('.home > footer a');
    await expect(instagram).toHaveAccessibleName(spoken('Instagram ↗'));
    await expect(instagram).toHaveAttribute('href', 'https://example.com/instagram');
    await expect(instagram).toHaveAttribute('target', '_blank');
    // shown in the Site language, so no `lang` of its own
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveAttribute('lang');
  }
});

const sizes = {
  phone: { width: 390, height: 844 },
  'phone-landscape': { width: 844, height: 390 },
  desktop: { width: 1280, height: 800 },
};

for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA']) {
  for (const [size, viewport] of Object.entries(sizes)) {
    test(`home screen screenshot: ${locale}, ${size} @release`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/${locale}`);
      // the site title is Owner text, which has no pseudo-language; the Shelf's label is a built-in one
      if (locale === 'en-XA') await expect(page.getByRole('list')).toHaveAccessibleName(/^\[.+~+\]$/);
      // long labels must wrap, never push the page sideways
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      // the home screen never scrolls vertically: everything fits in the window, nothing is cut off at the bottom
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height);
      for (const box of await page
        .getByRole('list')
        .getByRole('link')
        .evaluateAll((els) => els.map((e) => e.getBoundingClientRect())))
        expect(box.bottom).toBeLessThanOrEqual(viewport.height);
      // the Instagram link: a 44 px touch target inside the window, clear of the Podcasts link's, its © line on one line (#394)
      const instagram = (await page.locator('.home > footer a').boundingBox())!;
      const podcasts = (await page.locator('.podcasts a').boundingBox())!;
      expect(instagram.height).toBeGreaterThanOrEqual(44);
      expect(instagram.y).toBeGreaterThanOrEqual(podcasts.y + podcasts.height);
      expect(instagram.y + instagram.height).toBeLessThanOrEqual(viewport.height);
      const copyright = (await page.locator('.home > footer > span').boundingBox())!;
      const line = (await page.locator('.home > footer').boundingBox())!;
      expect(copyright.height).toBeLessThan(20);
      expect(instagram.x).toBeGreaterThan(copyright.x + copyright.width);
      expect(line.height).toBeLessThan(44);
      // no fullPage: the screen fits the window (above), and a full-page capture now and then fails in Chromium
      // ("Unable to capture screenshot") while other workers render WebGL
      await page.screenshot({ path: `screenshots/home-${locale}-${size}.png`, animations: 'disabled' });
    });
  }
}

// the server build's proxy reads Accept-Language, the release build's `/` the browser's languages (#365): both follow
// `negotiate`, and Playwright's `locale` sets both
for (const [browser, cookie, to] of [
  ['pl-PL', undefined, '/pl'],
  ['uk-UA', undefined, '/en'], // no neighbouring language: not ru
  ['ru-RU', 'be', '/be'], // the language cookie beats the browser's languages
] as const) {
  test(`a first visit to / in a ${browser} browser${cookie ? ` with the ${cookie} cookie` : ''} lands on ${to} ${browser === 'pl-PL' ? '@keep' : '@unit'}`, async ({
    browser: chromium,
    baseURL,
  }) => {
    const context = await chromium.newContext({ locale: browser });
    if (cookie) await context.addCookies([{ name: 'NEXT_LOCALE', value: cookie, url: baseURL! }]);
    const page = await context.newPage();
    await page.goto('/');
    await expect(page).toHaveURL(to);
    await expect(page.locator('html')).toHaveAttribute('lang', to.slice(1));
    await context.close();
  });
}
