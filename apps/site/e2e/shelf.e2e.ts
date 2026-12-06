import { expect, test } from './test';
import { hydrated } from './hydrated';
import en from '../messages/en.json' with { type: 'json' };

// The placeholder Books from `features/books/scripts/seed.ts`, which the web server seeds before building, in the real
// Books' shapes (`features/books/shapes.json`, #272): placeholder-three's Cover is landscape, shorter than the others.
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
    // the printed Title under the Cover is a second link to the same Book screen
    await expect(page.locator('.shelf-title a').nth(i)).toHaveText(b.title);
    await expect(cover.locator('img')).toHaveJSProperty('complete', true);
    expect(await cover.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    // at its own shape, neither stretched nor cropped: each Cover's shape differs from its Pages' (#67)
    const [shown, own] = await cover
      .locator('img')
      .evaluate((img: HTMLImageElement) => [img.width / img.height, img.naturalWidth / img.naturalHeight]);
    expect(shown).toBeCloseTo(own, 2);
  }
});

test('on a phone one Cover is ~75% of the width, the next peeks in, a swipe snaps to a Cover; the page does not scroll sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en');
  const list = page.getByRole('list', { name: 'Shelf' });
  expect(await list.evaluate((el) => [el.scrollWidth > el.clientWidth, getComputedStyle(el).scrollSnapType])).toEqual([
    true,
    'x mandatory',
  ]);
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
      // a landscape Cover's next copy after the 512w thumbnail is the viewer's 1024 px wide one: up to ~1.8x on a phone
      expect(w, `${src} for ${need} device px`).toBeLessThan(need * 1.8);
    }
    await ctx.close();
  });

test('the Covers rise in once on the first load and lift on hover and press', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en');
  // the entrance may be over by `load`, so this reads the animation the Covers were given, not a running one
  const rise = () =>
    page
      .getByRole('list', { name: 'Shelf' })
      .locator('li')
      .evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName));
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
  await page.mouse.move(
    ...(await cover.boundingBox().then((b) => [b!.x + b!.width / 2, b!.y + b!.height / 2] as const)),
  );
  await page.mouse.down();
  await expect.poll(lift).not.toBe('none');
  await page.mouse.up();
  // back on the Shelf from a Book screen: no second entrance
  await page.getByRole('link', { name: 'All books' }).click();
  await page.waitForURL('/en');
  await expect(cover).toBeVisible();
  expect(await rise()).toEqual(shelf.map(() => 'none'));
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

const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };

// #255: placeholder-three's landscape Cover is shorter than the others; at the bottom line (#245) it sat ~75 px lower
test('a shorter Cover is centred vertically in the row with the taller ones', async ({ page }) => {
  await page.setViewportSize(desktop);
  await page.goto('/en');
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished))); // the Covers' rise
  const boxes = await page
    .getByRole('list', { name: 'Shelf' })
    .locator('picture')
    .evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect()).map((r) => ({ h: r.height, mid: r.top + r.height / 2 })),
    );
  expect(Math.min(...boxes.map((b) => b.h))).toBeLessThan(0.9 * Math.max(...boxes.map((b) => b.h)));
  for (const b of boxes) expect(Math.abs(b.mid - boxes[0]!.mid)).toBeLessThanOrEqual(0.5);
});

for (const [size, viewport] of Object.entries({ desktop, phone }))
  test(`${size}: each Book's ⓘ opens that Book's info, and closing it leaves the home screen as it was`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/en');
    await hydrated(page);
    const books = page.getByRole('list', { name: 'Shelf' }).getByRole('listitem');
    for (const [i, b] of shelf.entries()) {
      const info = books.nth(i).getByRole('button', { name: en.Book.info });
      await info.scrollIntoViewIfNeeded();
      const box = (await info.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      const before = await page.evaluate(() => [
        location.href,
        document.querySelector('.shelf')!.scrollLeft,
        document.documentElement.scrollHeight,
      ]);
      // a click checks that nothing covers the ⓘ: on a phone, the ⓘ of the Book in view
      await info.click();
      const dialog = page.getByRole('dialog', { name: b.title });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText('A placeholder Book for development.')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(info).toBeFocused();
      expect(
        await page.evaluate(() => [
          location.href,
          document.querySelector('.shelf')!.scrollLeft,
          document.documentElement.scrollHeight,
        ]),
      ).toEqual(before);
    }
  });

// #292: the Title and its ⓘ icon, together, centred under the Cover: from the Title's first letter to the icon's right edge
for (const [size, viewport] of Object.entries({ desktop, phone }))
  test(`${size}: each Title row is centred under its Cover`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/en');
    for (const li of await page.getByRole('list', { name: 'Shelf' }).getByRole('listitem').all()) {
      const [cover, title, icon] = await li.evaluate((el) =>
        ['picture', '.shelf-title a', '.shelf-title svg'].map(
          (s) => el.querySelector(s)!.getBoundingClientRect().toJSON() as DOMRect,
        ),
      );
      expect(Math.abs((title!.left + icon!.right) / 2 - (cover!.left + cover!.right) / 2)).toBeLessThanOrEqual(1);
    }
  });

for (const [size, viewport] of Object.entries({ phone, desktop }))
  test(`Shelf screenshot: ${size}`, { tag: '@screenshots' }, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/en');
    await hydrated(page);
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished))); // the Covers' rise
    await page.screenshot({ path: `screenshots/shelf-${size}.png` });
  });

test('a click on a Title opens its Book screen', async ({ page }) => {
  await page.goto('/en');
  await hydrated(page);
  await page.locator('.shelf-title a').nth(1).click();
  await page.waitForURL(`/en/books/${shelf[1]!.slug}`);
});

for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA'])
  test(`${locale}: a long Title keeps its ellipsis and its ⓘ stays fully visible`, async ({ page }) => {
    for (const viewport of [desktop, phone]) {
      await page.setViewportSize(viewport);
      await page.goto(`/${locale}`);
      await hydrated(page);
      const title = page.locator('.shelf-title a').first();
      await title.evaluate((a) => (a.textContent = 'A long placeholder Title '.repeat(8)));
      expect(await title.evaluate((a) => a.scrollWidth > a.clientWidth && getComputedStyle(a).textOverflow)).toBe(
        'ellipsis',
      );
      const [item, info, list] = await page.evaluate(() =>
        ['.shelf li', '.shelf li button', '.shelf'].map(
          (s) => document.querySelector(s)!.getBoundingClientRect().toJSON() as DOMRect,
        ),
      );
      // inside its Book's slot, and inside the Shelf, which clips what overflows it
      expect(info!.left).toBeGreaterThanOrEqual(item!.left);
      expect(info!.right).toBeLessThanOrEqual(item!.right + 0.5);
      expect(info!.bottom).toBeLessThanOrEqual(list!.bottom);
    }
  });

for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA'])
  for (const [size, viewport] of Object.entries({ phone, desktop }))
    test(`Book info from the Shelf screenshot: ${locale}, ${size}`, { tag: '@screenshots' }, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(`/${locale}`);
      await hydrated(page);
      await page.locator('.shelf li button').first().click();
      await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1'); // its fade-in is over
      await page.screenshot({ path: `screenshots/shelf-info-${locale}-${size}.png` });
    });
