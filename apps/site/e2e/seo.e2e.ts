import { expect, test } from '@playwright/test';

test('the sitemap lists the home screen and each Book screen in all four Site languages', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text();
  for (const l of ['ru', 'be', 'pl', 'en']) {
    expect(xml).toContain(`/${l}</loc>`);
    expect(xml).toContain(`/${l}/books/placeholder-one</loc>`);
    expect(xml).toContain(`hreflang="${l}"`);
  }
  expect(xml).not.toContain('sign-in');
  expect(xml).not.toContain('en-XA');
});

test('robots keeps crawlers out of Edit mode and sign-in and names the sitemap', async ({ request }) => {
  const txt = await (await request.get('/robots.txt')).text();
  expect(txt).toContain('Disallow: /*/edit');
  expect(txt).toContain('Disallow: /*/sign-in');
  expect(txt).toMatch(/Sitemap: .*\/sitemap\.xml/);
});
