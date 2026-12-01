import { expect, test } from '@playwright/test';

// The placeholder Books from `features/books/scripts/seed.ts`, which the web server seeds before building.
const shelf = [
  { slug: 'placeholder-one', title: 'Книга-заглушка', lang: 'ru' },
  { slug: 'placeholder-two', title: 'Кніга-заглушка', lang: 'be' },
  { slug: 'placeholder-three', title: 'Ещё одна заглушка', lang: 'ru' },
];

test('the Shelf shows the published Books in Shelf order, linking to their Book screens', async ({ page }) => {
  await page.goto('/pl');
  const covers = page.getByRole('list', { name: 'Półka' }).getByRole('link');
  await expect(covers).toHaveCount(shelf.length);
  for (const [i, b] of shelf.entries()) {
    const cover = covers.nth(i);
    await expect(cover).toHaveAttribute('href', `/pl/books/${b.slug}`);
    await expect(cover).toHaveAccessibleName(b.title);
    // the printed Title, label included, stays in the Book language whatever the Site language
    await expect(cover).toHaveAttribute('lang', b.lang);
    await expect(cover).toHaveText(b.title);
    await expect(cover.locator('img')).toHaveJSProperty('complete', true);
    expect(await cover.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    // at its own shape, neither stretched nor cropped: placeholder-three's Cover is wider than its Pages (#67)
    const [shown, own] = await cover.locator('img').evaluate((img: HTMLImageElement) => [img.width / img.height, img.naturalWidth / img.naturalHeight]);
    expect(shown).toBeCloseTo(own, 2);
  }
});

test('Titles stay on one line with an ellipsis; the full Title is in aria-label', async ({ page }) => {
  await page.goto('/en');
  const title = page.getByText(shelf[2]!.title);
  expect(await title.evaluate((el) => [getComputedStyle(el).whiteSpace, getComputedStyle(el).textOverflow])).toEqual(['nowrap', 'ellipsis']);
  await expect(page.getByRole('link', { name: shelf[2]!.title })).toHaveAttribute('aria-label', shelf[2]!.title);
});

test('on a phone the Shelf scrolls sideways with snap and 44 pt targets, the page does not', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en');
  const list = page.getByRole('list', { name: 'Shelf' });
  expect(await list.evaluate((el) => [el.scrollWidth > el.clientWidth, getComputedStyle(el).scrollSnapType])).toEqual([true, 'x mandatory']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const box of await list.getByRole('link').evaluateAll((els) => els.map((e) => e.getBoundingClientRect())))
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
});
