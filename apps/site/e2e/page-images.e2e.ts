import { expect, test, type Page } from '@playwright/test';

// placeholder-one: copies at long side 1024 / 2048, and 4096 for the Cover only (`features/books/scripts/seed.ts`)
const one = '/en/books/placeholder-one';
test.use({ reducedMotion: 'reduce' });

/** Long sides of the web copies the page asked for, e.g. [1024, 1024, 1024]. */
const copiesLoaded = (page: Page) => {
  const sizes: number[] = [];
  page.on('request', (r) => {
    const m = /\/books\/placeholder-one\/[0-9a-f]+-(\d+)\.(webp|avif)$/.exec(r.url());
    if (m) sizes.push(Number(m[1]));
  });
  return sizes;
};

const open = async (page: Page) => {
  await page.goto(one);
  // the viewer reports once its pages are in; CI's software WebGL takes seconds over a 4096 px Cover (#190)
  await expect(page.locator('.book-counter')).toContainText('1 /', { timeout: 15_000 });
};

test('a phone asks for no 4096 px copy', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sizes = copiesLoaded(page);
  await open(page);
  expect(sizes.length).toBeGreaterThan(0);
  expect(sizes).not.toContain(4096);
});

test('resizing to a larger Page loads a larger copy, shrinking back loads nothing', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  const sizes = copiesLoaded(page);
  await open(page);
  expect(new Set(sizes)).toEqual(new Set([1024]));
  await page.setViewportSize({ width: 2560, height: 1440 });
  await expect.poll(() => sizes).toContain(2048);
  const loaded = sizes.length;
  await page.setViewportSize({ width: 800, height: 600 });
  await page.waitForTimeout(500);
  expect(sizes.length).toBe(loaded);
});

test.describe('a large Retina screen', () => {
  test.use({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 2 });

  test('uses the 4096 px copy where there is one', async ({ page }) => {
    const sizes = copiesLoaded(page);
    await open(page);
    expect(sizes.toSorted()).toEqual([2048, 2048, 4096]);
  });
});
