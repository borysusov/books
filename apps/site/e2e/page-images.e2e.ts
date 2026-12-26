import { visit } from './book';
import { expect, test, type Page } from './test';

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

test('resizing to a larger Page loads a larger copy, shrinking back loads no smaller one @unit', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  const sizes = copiesLoaded(page);
  await visit(page, one);
  expect(new Set(sizes)).toEqual(new Set([1024]));
  await page.setViewportSize({ width: 2560, height: 1440 });
  await expect.poll(() => sizes).toContain(2048);
  // all of the larger ones: the curl's Worker also reads the open Pages' copies again, one after another (#426)
  let loaded = 0;
  await expect.poll(() => loaded === (loaded = sizes.length), { intervals: [1000] }).toBe(true);
  await page.setViewportSize({ width: 800, height: 600 });
  await page.waitForTimeout(500);
  // on a slow machine more of the larger ones may still come after a second's pause; a smaller one never does
  expect(sizes.slice(loaded)).not.toContain(1024);
});
