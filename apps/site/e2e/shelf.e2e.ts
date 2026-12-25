import { expect, test, type Page } from './test';
import { hydrated } from './hydrated';
import en from '../messages/en.json' with { type: 'json' };

// The placeholder Books from `features/books/scripts/seed.ts`, which the web server seeds before building, in the real
// Books' shapes (`features/books/shapes.json`, #272): placeholder-three's Cover is landscape, shorter than the others.
const shelf = [
  { slug: 'placeholder-one', title: 'Книга-заглушка', lang: 'ru' },
  { slug: 'placeholder-two', title: 'Кніга-заглушка', lang: 'be' },
  { slug: 'placeholder-three', title: 'Ещё одна заглушка', lang: 'ru' },
];
const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };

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

// #411: the scroller was 16 px short of the screen on both sides, so the peeking Cover was cut before the screen's edge
test('on a phone only the screen cuts the peeking Cover, and the page does not scroll sideways, at 320 px too', async ({
  page,
}) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: phone.height });
    await page.goto('/en');
    const list = page.getByRole('list', { name: 'Shelf' });
    await expect(list).not.toHaveAttribute('data-rise'); // the Covers are up
    expect(await list.evaluate((el) => [el.getBoundingClientRect().left, el.clientWidth])).toEqual([0, width]);
    // the second Cover runs past the screen's edge, and what is drawn in the screen's last px is that Cover
    const peeking = list.getByRole('link').nth(1);
    const box = (await peeking.locator('picture').boundingBox())!;
    expect(box.x).toBeLessThan(width);
    expect(box.x + box.width).toBeGreaterThan(width);
    expect(
      await peeking.evaluate(
        (el, [x, y]) => el.contains(document.elementFromPoint(x!, y!)),
        [width - 1, box.y + box.height / 2],
      ),
    ).toBe(true);
    // nothing to scroll to, also where the overflow is hidden: a focus or a script would still move it
    expect(
      await page.evaluate(() =>
        [document.documentElement, document.querySelector('.home')!].map((el) => el.scrollWidth - el.clientWidth),
      ),
    ).toEqual([0, 0]);
  }
});

// where the first Cover stood and how wide each was before the Shelf reached the screen's edges (#411)
for (const [size, viewport, left, widths] of [
  ['phone', phone, 28, [292.5, 292.5, 292.5]],
  // where 60% of the window's height sets the Covers' size: at 1280×800 the room left does, which the font's lines change (#428)
  ['desktop', { width: 1440, height: 900 }, 49.8, [430.4, 427.4, 450.7]],
] as const)
  test(`${size}: the first Cover's place and every Cover's size`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/en');
    const list = page.getByRole('list', { name: 'Shelf' });
    await expect(list).not.toHaveAttribute('data-rise'); // the Covers are up
    const boxes = await list
      .locator('picture')
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map(({ left, width }) => ({ left, width })));
    expect(boxes[0]!.left).toBeCloseTo(left, 0);
    boxes.forEach((b, i) => expect(b.width).toBeCloseTo(widths[i]!, 0));
  });

test('on a phone every Cover snaps to the same place, and the last one rests in view with room beside it', async ({
  page,
}) => {
  await page.setViewportSize(phone);
  await page.goto('/en');
  const list = page.getByRole('list', { name: 'Shelf' });
  await expect(list).not.toHaveAttribute('data-rise'); // the Covers are up
  const covers = list.locator('picture');
  const place = (i: number) => covers.nth(i).evaluate((el) => el.getBoundingClientRect().left);
  const first = await place(0);
  // within a px: a Cover's place falls between two, and a scroll position may be a whole one
  // near the next Cover's place, not at it: the snap does the rest
  await list.evaluate((el) => el.scrollBy({ left: 250 }));
  await expect.poll(async () => Math.abs((await place(1)) - first)).toBeLessThanOrEqual(1);
  await list.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  // the row ends before the last Cover reaches that place: it rests against the room at the end, as wide as the first's
  await expect
    .poll(() =>
      covers.last().evaluate((el, room) => Math.abs(innerWidth - el.getBoundingClientRect().right - room), first),
    )
    .toBeLessThanOrEqual(1);
  expect(await place(shelf.length - 1)).toBeGreaterThan(first);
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
      // the landscape Cover on a phone too (#290): a copy between the 512w thumbnail and 1024w keeps it under 1.6x
      expect(w, `${src} for ${need} device px`).toBeLessThan(need * 1.6);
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
      .evaluateAll((els) => els.map((e) => getComputedStyle(e).animationName.split(',')[0]));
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

test('on a first visit every Cover rises, and the curl is set up only after (#384)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // the order of what happens: the rise's start and end, and each WebGL context
  await page.addInitScript(() => {
    const order: string[] = ((window as unknown as { order: string[] }).order = []);
    for (const type of ['animationstart', 'animationend'])
      addEventListener(type, (e) => (e as AnimationEvent).animationName === 'shelf-rise' && order.push(type), true);
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: Parameters<typeof get>) {
      if (String(a[0]).startsWith('webgl')) order.push('webgl');
      return get.apply(this, a);
    } as typeof get;
  });
  const order = () => page.evaluate(() => (window as unknown as { order: string[] }).order);
  await page.goto('/en');
  await expect.poll(order, { timeout: 15_000 }).toContain('webgl');
  const all = await order();
  expect(all.filter((s) => s === 'animationstart')).toHaveLength(shelf.length);
  expect(all.lastIndexOf('animationend')).toBeLessThan(all.indexOf('webgl'));
  expect(all.filter((s) => s === 'animationend')).toHaveLength(shelf.length);
});

for (const [size, viewport] of Object.entries({ desktop, phone }))
  test(`the rehearsal of the Opening cannot be seen on the Shelf, ${size} (#384)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    // held as it is drawn: `steady` gets no frames, so it does not end, and its transition stands still
    await page.addInitScript(() => {
      const w = window as unknown as { held?: boolean; letGo?: () => void };
      const frame = window.requestAnimationFrame;
      new MutationObserver(async () => {
        if (w.letGo || !('rehearsal' in document.documentElement.dataset)) return;
        const waiting: FrameRequestCallback[] = [];
        window.requestAnimationFrame = (f) => waiting.push(f);
        w.letGo = () => {
          window.requestAnimationFrame = frame;
          waiting.forEach((f) => frame(f));
        };
        while (!document.getAnimations().some((a) => (a.effect as KeyframeEffect).pseudoElement?.includes('new(')))
          await new Promise((done) => setTimeout(done, 5));
        document.getAnimations().forEach((a) => a.pause());
        w.held = true;
      }).observe(document, { subtree: true, attributeFilter: ['data-rehearsal'] });
    });
    await page.goto('/en');
    await page.waitForFunction(() => (window as unknown as { held?: boolean }).held);
    const during = await page.screenshot({ animations: 'allow' });
    await page.evaluate(() => (window as unknown as { letGo: () => void }).letGo());
    await expect(page.locator('html[data-rehearsal]')).toHaveCount(0);
    const after = await page.screenshot({ animations: 'allow' });
    // how much any patch or line of 25 px changes, on average over its pixels, of 255. Not a lone pixel: Chrome draws a Cover's
    // round corner in either of two ways each time it paints it, 4 pixels up to 21 apart (#413). The test runs at 1x: at
    // an emulated 2x the pictures of a View Transition are taken at 1x and look soft, as they do not on a real 2x screen.
    const far = await page.evaluate(
      async (shots) => {
        const [a, b] = await Promise.all(
          shots.map(async (shot) => {
            const img = new Image();
            img.src = `data:image/png;base64,${shot}`;
            await img.decode();
            const canvas = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
            canvas.drawImage(img, 0, 0);
            return canvas.getImageData(0, 0, img.width, img.height);
          }),
        );
        const { width, height } = a!;
        let most = 0;
        // 25 px each: a square, and a piece of a line across and down
        for (const [w, h] of [
          [5, 5],
          [25, 1],
          [1, 25],
        ] as const)
          for (let channel = 0; channel < 3; channel++)
            for (let y = 0; y <= height - h; y++)
              for (let x = 0; x <= width - w; x++) {
                let sum = 0;
                for (let i = 0; i < w * h; i++) {
                  const at = ((y + Math.floor(i / w)) * width + x + (i % w)) * 4 + channel;
                  sum += Math.abs(a!.data[at]! - b!.data[at]!);
                }
                most = Math.max(most, sum / (w * h));
              }
        return most;
      },
      [during.toString('base64'), after.toString('base64')],
    );
    // twice the larger measurement (ADR-0009): 3.3 on the Mac's GPU with the real Books, 3 in CI's software drawing. A
    // rehearsal broken on purpose is 11 or more
    expect(far).toBeLessThanOrEqual(7);
  });

test('the Covers wait in the page’s own HTML, and no Cover’s shadow fades in while it loads (#395)', async ({
  page,
}) => {
  expect(await (await page.request.get('/en')).text()).toMatch(/<ul[^>]* data-wait=""/);
  // the stylesheet comes last, and the page is asked for style before it: the shadow then goes from none to its own
  await page.addInitScript(() => {
    const w = window as unknown as { faded: string[] };
    w.faded = [];
    addEventListener(
      'transitionrun',
      (e) => e.target instanceof HTMLPictureElement && w.faded.push(e.propertyName),
      true,
    );
  });
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\.css$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/en', { waitUntil: 'commit' });
  const cover = page.locator('.shelf picture').first();
  await expect(cover).toHaveCSS('box-shadow', 'none');
  release();
  await expect(cover).not.toHaveCSS('box-shadow', 'none');
  await expect(page.locator('.shelf')).not.toHaveAttribute('data-rise');
  expect(await page.evaluate(() => (window as unknown as { faded: string[] }).faded)).toEqual([]);
});

test('the home screen’s text comes with the Covers, not before them, on a first visit (#384)', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/\/books\/.+\.(avif|webp)$/, async (route) => {
    await held;
    await route.continue();
  });
  // what shows at the moment the wait ends, and before it
  await page.addInitScript(() => {
    const seen: string[] = ((window as unknown as { seen: string[] }).seen = []);
    new MutationObserver(() => {
      const [title, list] = [document.querySelector('.home > h1'), document.querySelector('.shelf')];
      if (title && list) seen.push(`${list.hasAttribute('data-wait')} ${getComputedStyle(title).visibility}`);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-wait'] });
  });
  await page.goto('/en', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.home > h1')).toBeHidden();
  release();
  await expect(page.locator('.home > h1')).toBeVisible();
  const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  expect([...new Set(seen)]).toEqual(['true hidden', 'false visible']);
});

test.describe('nothing leaves the home screen blank (#384)', () => {
  const shows = async (page: Page) => {
    await expect(page.locator('.home > h1')).toBeVisible();
    await expect(page.locator('.home > footer')).toBeVisible();
    const first = page.getByRole('list', { name: 'Shelf' }).locator('li').first();
    await expect(first).toHaveCSS('opacity', '1');
    await expect(first.locator('picture')).toBeVisible();
  };

  test('Covers that never come: their placeholders show', async ({ page }) => {
    await page.route(/\/books\/.+\.(avif|webp)$/, () => {});
    await page.goto('/en', { waitUntil: 'domcontentloaded' });
    await shows(page);
  });

  test('a browser that never says when a Cover is drawn', async ({ page }) => {
    await page.addInitScript(() => {
      const { observe } = PerformanceObserver.prototype;
      PerformanceObserver.prototype.observe = function (o) {
        if (o?.type !== 'element') observe.call(this, o);
      };
    });
    await page.goto('/en');
    await shows(page);
  });

  test('a page cut off before its script (#395)', async ({ page }) => {
    await page.route('**/en', async (route) => {
      const html = await (await route.fetch()).text();
      await route.fulfill({ contentType: 'text/html', body: html.slice(0, html.indexOf('<script>for ')) });
    });
    await page.goto('/en');
    const list = page.getByRole('list', { name: 'Shelf' });
    await expect(list.locator('li').first()).toHaveCSS('opacity', '1');
    await expect(list.locator('picture').first()).toBeVisible();
    await expect(list).toHaveAttribute('data-wait', '');
  });

  test('no JavaScript', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto('/en');
    await shows(page);
    await context.close();
  });

  test('reduced motion waits for nothing', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route(/\/books\/.+\.(avif|webp)$/, () => {});
    await page.goto('/en', { waitUntil: 'commit' });
    await shows(page);
    // shown with the wait never ended: nothing took it away
    await expect(page.getByRole('list', { name: 'Shelf' })).toHaveAttribute('data-wait');
  });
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

// #255: placeholder-three's landscape Cover is shorter than the others; at the bottom line (#245) it sat ~75 px lower
test('a shorter Cover is centred vertically in the row with the taller ones', async ({ page }) => {
  await page.setViewportSize(desktop);
  await page.goto('/en');
  await expect(page.locator('.shelf[data-rise]')).toHaveCount(0); // the Covers are up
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

// #427: the window was 40rem round a 27rem column, 104 px empty on each side
for (const locale of ['ru', 'be', 'pl', 'en'])
  test(`${locale}: the Book info fits its text at every size, with equal sides and nothing cut or under the ✕`, async ({
    page,
  }) => {
    await page.goto(`/${locale}`);
    await hydrated(page);
    const three = page.locator('.shelf li').nth(2); // with a Translated title, but in Russian, its own language
    await three.getByRole('button').click();
    const info = page.getByRole('dialog', { name: shelf[2]!.title });
    await expect(info).toHaveCSS('opacity', '1'); // it has risen into place
    await expect(info.locator('.italic')).toHaveCount(locale === 'ru' ? 0 : 1);
    for (const [width, height, side] of [
      [320, 568, 24],
      [390, 844, 24],
      [844, 390, 32],
      [1280, 800, 32],
      [1440, 900, 32],
    ] as const) {
      await page.setViewportSize({ width, height });
      // the texts' own sides, by a range: a cut word sticks out of its paragraph, not the paragraph itself
      const { box, column, texts, close, sideways } = await info.evaluate((el) => {
        const rect = (e: Element | Range) => e.getBoundingClientRect().toJSON() as DOMRect;
        return {
          box: rect(el),
          column: rect(el.querySelector('.book-description')!),
          texts: [...el.querySelectorAll('.book-info :is(h2, p)')].map((e) => {
            const range = document.createRange();
            range.selectNodeContents(e);
            return { left: rect(range).left, right: rect(range).right, top: rect(e).top };
          }),
          close: rect(el.querySelector('[data-slot=dialog-close]')!),
          sideways: [el, document.documentElement].map((e) => e.scrollWidth - e.clientWidth),
        };
      });
      const at = `${width}×${height}`;
      expect(box.width, at).toBe(Math.min(496, width - 32));
      expect([column.left - box.left, box.right - column.right], at).toEqual([side, side]);
      expect(sideways, at).toEqual([0, 0]);
      expect(box.top, at).toBeGreaterThanOrEqual(16);
      expect(box.bottom, at).toBeLessThanOrEqual(height - 16);
      for (const text of texts) {
        expect(text.left, at).toBeGreaterThanOrEqual(column.left - 0.5);
        expect(text.right, at).toBeLessThanOrEqual(column.right + 0.5);
        expect(text.top, at).toBeGreaterThanOrEqual(close.bottom);
      }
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
      expect(Math.abs((title!.left + icon!.right) / 2 - (cover!.left + cover!.right) / 2)).toBeLessThanOrEqual(0.02); // twice 0.008 px, the most on CI and the Mac (ADR-0009)
    }
  });

for (const [size, viewport] of Object.entries({ phone, desktop }))
  test(`Shelf screenshot: ${size}`, { tag: '@screenshots' }, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/en');
    await hydrated(page);
    await expect(page.locator('.shelf[data-rise]')).toHaveCount(0); // the Covers are up
    await page.screenshot({ path: `screenshots/shelf-${size}.png` });
  });

// #428: ⓘ's press area reached 4 px over the Cover, so a tap there opened the Book info, and 8 px over the Title's end
for (const locale of ['ru', 'be', 'pl', 'en'])
  test(`${locale}: at every size the Title and ⓘ stand clear of the Cover and of each other, and the home screen does not scroll`, async ({
    page,
  }) => {
    await page.goto(`/${locale}`);
    await hydrated(page);
    await expect(page.locator('.shelf[data-rise]')).toHaveCount(0); // the Covers are up
    const books = page.locator('.shelf li');
    for (const [width, height] of [
      [320, 568],
      [390, 664],
      [390, 844],
      [844, 390],
      [1280, 800],
      [1366, 650],
      [1440, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      const at = `${width}×${height}`;
      expect(
        await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll('.home, .shelf')].map(
            (el) => el.scrollHeight - el.clientHeight,
          ),
        ),
        at,
      ).toEqual([0, 0, 0]);
      for (const book of await books.all()) {
        await book.getByRole('button').scrollIntoViewIfNeeded();
        await page.keyboard.press('Shift'); // the keyboard in use, so a focus shows its ring
        await book.getByRole('button').focus();
        // the ring fades in: read once nothing on the button moves
        await expect
          .poll(() => book.getByRole('button').evaluate((b) => b.getAnimations({ subtree: true }).length))
          .toBe(0);
        const seen = await book.evaluate((li) => {
          const rect = (e: Element | Range) => e.getBoundingClientRect().toJSON() as DOMRect;
          const link = li.querySelector('.shelf-title a')!;
          const button = li.querySelector('button')!;
          const text = document.createRange();
          text.selectNodeContents(link);
          // how far a focus ring, an outline, reaches past its element
          const ring = (e: Element) => {
            const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(e);
            return outlineStyle === 'none' ? 0 : parseFloat(outlineWidth) + parseFloat(outlineOffset);
          };
          const cover = rect(li.querySelector('picture')!);
          // what a tap finds along the Cover's bottom edge and across it
          const taps = [0.02, 0.25, 0.5, 0.75, 0.98].flatMap((x) =>
            [0.02, 0.5, 0.98, 1 - 1 / cover.height].map((y) => [
              cover.left + cover.width * x,
              cover.top + cover.height * y,
            ]),
          );
          return {
            cover,
            title: rect(link),
            text: rect(text),
            button: { ...rect(button), ring: ring(button) },
            icon: { ...rect(button.querySelector('svg')!), ring: ring(button.querySelector('svg')!) },
            shelf: rect(li.closest('.shelf')!),
            next: li.nextElementSibling && rect(li.nextElementSibling.querySelector('.shelf-title a')!),
            missed: taps
              .filter(([x]) => x! >= 0 && x! < innerWidth) // a Cover may peek
              .filter(([x, y]) => !li.querySelector('a')!.contains(document.elementFromPoint(x!, y!))),
          };
        });
        const { cover, title, text, button, icon, shelf, next } = seen;
        expect(seen.missed, at).toEqual([]);
        expect(Math.min(button.width, button.height), at).toBeGreaterThanOrEqual(44);
        expect(title.top - cover.bottom, at).toBeCloseTo(16, 0);
        expect(icon.width, at).toBe(20);
        expect(icon.ring, at).toBeGreaterThan(0); // the ring is there
        const textEnd = Math.min(title.right, text.right); // a cut Title ends where its box does
        for (const area of [button, icon]) {
          expect(area.top - area.ring, at).toBeGreaterThan(cover.bottom);
          expect(area.left - area.ring, at).toBeGreaterThanOrEqual(textEnd);
          expect(area.bottom + area.ring, at).toBeLessThanOrEqual(shelf.bottom);
        }
        // room for a few letters before the ellipsis: a phone on its side left 9 px, half a letter
        expect(title.width, at).toBeGreaterThanOrEqual(Math.min(text.width, 64) - 0.5);
        // whole, or cut by its ellipsis: never by its height, nor by the Shelf's edge
        expect(text.height, at).toBeLessThanOrEqual(title.height + 0.5);
        expect(title.bottom, at).toBeLessThanOrEqual(shelf.bottom);
        // the row, wider than its Cover on a phone on its side, ends inside the screen and before the next Title
        expect(title.left, at).toBeGreaterThanOrEqual(0);
        expect(button.right, at).toBeLessThanOrEqual(Math.min(width, next?.left ?? width));
      }
    }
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
      await expect(page.locator('.shelf[data-rise]')).toHaveCount(0); // the Covers are up: a rising ⓘ is still too low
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

// #439: 1280×800 zoomed to 400% (320×200), and other windows with no room for a Cover: none had any height
for (const [width, height] of [
  [320, 200],
  [320, 256],
  [1024, 320],
] as const)
  test(`${width}×${height}: every Cover is at least 120 px tall, and the page scrolls to its last link`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/en');
    await hydrated(page);
    for (const cover of await page.locator('.shelf picture').all())
      expect((await cover.boundingBox())!.height).toBeGreaterThanOrEqual(119.5);
    const last = page.locator('.home a[href]').last();
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, 2000);
    await expect(last).toBeInViewport({ ratio: 0.99 });
    expect(await page.locator('.home').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  });
