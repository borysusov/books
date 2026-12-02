import { expect, test } from '@playwright/test';
import { hydrated } from './hydrated';

// The placeholder Books from `features/books/scripts/seed.ts`, which the web server seeds before building.
const shelf = [
  { slug: 'placeholder-one', title: 'Книга-заглушка', lang: 'ru' },
  { slug: 'placeholder-two', title: 'Кніга-заглушка', lang: 'be' },
  { slug: 'placeholder-three', title: 'Ещё одна заглушка', lang: 'ru' },
];

test('the Shelf shows the published Books in Shelf order, linking to their Book screens', { tag: '@smoke' }, async ({ page }) => {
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

test('on a desktop the three Covers sit in one row, each at least half the window tall', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en');
  const boxes = await page.getByRole('list', { name: 'Shelf' }).locator('picture').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
  expect(boxes).toHaveLength(shelf.length);
  for (const b of boxes) {
    expect(b.height).toBeGreaterThanOrEqual(400);
    expect(b.right).toBeLessThanOrEqual(1280);
    expect(Math.abs(b.top + b.height / 2 - (boxes[0]!.top + boxes[0]!.height / 2))).toBeLessThan(b.height / 4);
  }
});

test('on a phone one Cover is ~75% of the width, the next peeks in, a swipe snaps to a Cover; the page does not scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en');
  const list = page.getByRole('list', { name: 'Shelf' });
  expect(await list.evaluate((el) => [el.scrollWidth > el.clientWidth, getComputedStyle(el).scrollSnapType])).toEqual([true, 'x mandatory']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const [first, second] = await list.locator('picture').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
  expect(first!.width / 390).toBeGreaterThan(0.7);
  expect(first!.width / 390).toBeLessThan(0.8);
  expect(second!.left).toBeLessThan(390 - 16); // peeking in, visibly
  // a short swipe lands on the next Cover, not between two
  await list.evaluate((el) => el.scrollBy({ left: 60 }));
  // snapped: some Cover starts exactly at the scroll padding
  const snapped = (el: HTMLElement) => {
    const edge = el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).scrollPaddingLeft);
    return el.scrollLeft > 0 && [...el.children].some((li) => Math.abs(li.getBoundingClientRect().left - edge) < 2);
  };
  await expect.poll(() => list.evaluate(snapped)).toBe(true);
  for (const box of await list.getByRole('link').evaluateAll((els) => els.map((e) => e.getBoundingClientRect())))
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
});

// The file picked from `sizes` and `srcset` is at least the Cover's device-pixel width, and not much more:
// the next candidate up is at most ~1.5x (256, 512, then the viewer copies from 768).
for (const [name, viewport, dpr] of [
  ['desktop, DPR 1', { width: 1280, height: 800 }, 1],
  ['desktop, DPR 2', { width: 1280, height: 800 }, 2],
  ['phone, DPR 2', { width: 390, height: 844 }, 2],
] as const)
  test(`${name}: the loaded Cover copy matches its rendered size`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: dpr });
    const page = await ctx.newPage();
    await page.goto('/en');
    for (const img of await page.getByRole('list', { name: 'Shelf' }).locator('img').all()) {
      await expect(img).toHaveJSProperty('complete', true);
      // the file's own width: `naturalWidth` of a srcset image is divided by the picked density
      const [src, w, need] = await img.evaluate(async (el: HTMLImageElement, dpr) => {
        const file = new Image();
        file.src = el.currentSrc;
        await file.decode();
        return [el.currentSrc, file.naturalWidth, el.getBoundingClientRect().width * dpr] as const;
      }, dpr);
      expect(w, `${src} for ${need} device px`).toBeGreaterThanOrEqual(need);
      expect(w, `${src} for ${need} device px`).toBeLessThan(need * 1.6);
    }
    await ctx.close();
  });

test('the Covers rise in once on the first load and lift on hover and press', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en');
  // the entrance may be over by `load`, so this reads the animation the Covers were given, not a running one
  const rise = () => page.getByRole('list', { name: 'Shelf' }).locator('li').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
  expect(await rise()).toEqual(shelf.map(() => 'shelf-rise'));
  await hydrated(page);
  // dropped once the last Cover is up
  await expect(page.getByRole('list', { name: 'Shelf' })).not.toHaveAttribute('data-rise');
  const cover = page.getByRole('link', { name: shelf[0]!.title });
  const lift = () => cover.locator('picture').evaluate((el) => getComputedStyle(el).translate);
  await cover.hover();
  await expect.poll(lift).not.toBe('none');
  await page.mouse.move(0, 0);
  await expect.poll(lift).toBe('none');
  await page.mouse.move(...(await cover.boundingBox().then((b) => [b!.x + b!.width / 2, b!.y + b!.height / 2] as const)));
  await page.mouse.down();
  await expect.poll(lift).not.toBe('none');
  await page.mouse.up();
  // back on the Shelf from a Book screen: no second entrance
  await page.getByRole('link', { name: 'All books' }).click();
  await page.waitForURL('/en');
  await expect(cover).toBeVisible();
  expect(await rise()).toEqual(shelf.map(() => 'none'));
});

test('reduced motion: no entrance and no lift', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en');
  const rise = page.getByRole('list', { name: 'Shelf' }).locator('li').evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
  expect(await rise).toEqual(shelf.map(() => 'none'));
  const cover = page.getByRole('link', { name: shelf[0]!.title });
  await cover.hover();
  expect(await cover.locator('picture').evaluate((el) => [getComputedStyle(el).translate, el.getAnimations().length])).toEqual(['none', 0]);
});

// ~2x the Cover width of #63's 60 KB budget since #65, so ~2.25x the pixels at DPR 2 (768 px copies, not 512)
test('the three Covers on a first load transfer under 150 KB together', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const sizes = new Map<string, number>();
  page.on('response', async (r) => {
    if (r.request().resourceType() === 'image' && r.url().includes('/books/')) sizes.set(r.url(), (await r.body()).length);
  });
  await page.goto('/en');
  const imgs = page.getByRole('list', { name: 'Shelf' }).locator('img');
  for (const img of await imgs.all()) await expect(img).toHaveJSProperty('complete', true);
  await expect.poll(() => sizes.size).toBe(shelf.length);
  const total = [...sizes.values()].reduce((a, b) => a + b, 0);
  expect(total, JSON.stringify(Object.fromEntries(sizes))).toBeLessThan(150_000);
  await ctx.close();
});

test('the Shelf Covers are fetched early and keep a soft, glass-like blur until they load', async ({ page }) => {
  await page.goto('/en');
  for (const img of await page.getByRole('list', { name: 'Shelf' }).locator('img').all()) {
    await expect(img).toHaveAttribute('fetchpriority', 'high');
    await expect(img).not.toHaveAttribute('loading', 'lazy');
    // the tiny placeholder, blurred behind the image rather than stretched into blocks (#153)
    const blur = await img.evaluate((el) => getComputedStyle(el.parentElement!, '::before'));
    expect(blur.backgroundImage).toMatch(/^url\("data:image\/webp;base64,/);
    expect(blur.filter).toMatch(/blur\(/);
  }
});

test('a Cover has its final size before its image loads and keeps it (#153)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  // hold the Cover files, as a slow network would
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/books\/.+\.(avif|webp)$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/en', { waitUntil: 'domcontentloaded' });
  const cover = page.getByRole('list', { name: 'Shelf' }).locator('picture').first();
  const width = () => cover.evaluate((el) => el.getBoundingClientRect().width);
  const before = await width();
  expect(before / 390).toBeGreaterThan(0.7); // ~75% of a phone's width, not the Title's
  release();
  await expect(cover.locator('img')).toHaveJSProperty('complete', true);
  expect(await width()).toBe(before);
});
