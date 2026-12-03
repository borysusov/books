import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import pl from '../messages/pl.json' with { type: 'json' };
import { E2E_CONTACT } from '../playwright.config';
import { endonyms } from '../src/i18n/routing';
import { DEFAULTS } from '@books/page-curl';
import { BOARD } from '@books/page-curl/frame';
import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { endCardColours } from '../src/app/[locale]/books/[slug]/tone';
import { hydrated } from './hydrated';

// The placeholder Books from `features/books/scripts/seed.ts`:
// placeholder-one: `single`, ru, Cover + 2 Pages; placeholder-two: `spread`, be, Cover + 4 Pages.
const one = '/en/books/placeholder-one';
const two = '/en/books/placeholder-two';
// Turns are instant (reduced motion) unless a test is about the animation: CI renders WebGL in software, where an
// animated Turn can outlast an assertion's timeout.
test.use({ reducedMotion: 'reduce' });

const sizes = { phone: { width: 390, height: 844 }, landscape: { width: 844, height: 390 }, desktop: { width: 1280, height: 800 } };

// `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
const counter = (page: Page) => page.locator('.book-counter:visible');
const next = (page: Page) => page.getByRole('button', { name: en.Book.next });
const prev = (page: Page) => page.getByRole('button', { name: en.Book.prev });
/** The Page (the right-hand one in a Spread): the End card under it has the same rect. */
const pageBox = async (page: Page) => (await page.locator('.end-card').boundingBox())!;

const open = async (page: Page, path: string, viewport = sizes.desktop) => {
  await page.setViewportSize(viewport);
  await page.goto(path);
  await hydrated(page);
  await expect(counter(page)).toContainText('1 /'); // the viewer reports once its pages are in
};

const drag = async (page: Page, from: number, to: number) => {
  const box = await pageBox(page);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * from, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to, y, { steps: 12 });
  // hold still before letting go, so the release is not a flick
  await page.waitForTimeout(300);
  await page.mouse.move(box.x + box.width * to, y);
  await page.mouse.up();
};

test('an unknown slug shows the not-found screen in the Site language', async ({ page }) => {
  expect((await page.goto('/pl/books/missing'))?.status()).toBe(404);
  await expect(page.getByRole('heading')).toHaveText(pl.NotFound.title);
});

test('the top bar, the Title rows and the Book; nothing scrolls, every control is at least 44×44', async ({ page }) => {
  await open(page, one);
  await expect(page).toHaveTitle('Книга-заглушка');
  await expect(page.getByRole('link', { name: en.Book.back })).toHaveAttribute('href', '/en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Книга-заглушка');
  await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'ru');
  await expect(page.getByText('Placeholder Book 1')).toBeVisible();
  await expect(page.getByText('In Russian')).toBeVisible();
  for (const control of await page.locator('header :is(a, button):visible, .book-turns button').all()) {
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height), await control.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(44);
  }
  for (const viewport of Object.values(sizes)) {
    await page.setViewportSize(viewport);
    const [w, h] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
    expect([w, h]).toEqual([viewport.width, viewport.height]);
  }
});

// #211: on a phone the Book screen is the Book and the back arrow; the rest stays for screen readers only
for (const size of ['phone', 'landscape'] as const) {
  test(`${size}: only the Book and the back arrow show, the Book as large as fits`, async ({ page }) => {
    const viewport = sizes[size];
    await open(page, one, viewport);
    const back = page.getByRole('link', { name: en.Book.back });
    await expect(back).toBeInViewport();
    const box = (await back.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    for (const hidden of ['.book-titles', '.book-turns', '.book-dots', '.book-bar > div']) {
      const r = await page.locator(hidden).evaluate((e) => e.getBoundingClientRect());
      expect(r.width * r.height, hidden).toBeLessThanOrEqual(1);
    }
    // still there for screen readers
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Книга-заглушка');
    await expect(next(page)).toHaveCount(1);
    // the Book's box is the whole screen but the 0.25rem side gutters, and the arrow does not cover the Page
    const view = (await page.locator('.book-view').boundingBox())!;
    expect(view.height).toBe(viewport.height);
    expect(view.width).toBe(viewport.width - 8);
    const p = await pageBox(page);
    expect(box.y + box.height <= p.y || box.x + box.width <= p.x).toBe(true);
  });
}

test('one Page on phones, a Spread on wide screens; a `single` Book is always one Page', async ({ page }) => {
  await open(page, two, sizes.phone);
  await expect(counter(page)).toHaveText(/^1 \/ 6/);
  await open(page, two);
  await expect(counter(page)).toHaveText(/^1 \/ 4Spread 1 of 4$/);
  await open(page, one);
  await expect(counter(page)).toHaveText(/^1 \/ 4/);
});

test('the Turn buttons count Pages and the End card, announce them and stop at the End card', { tag: '@smoke' }, async ({ page }) => {
  await open(page, one);
  await expect(prev(page)).toBeDisabled();
  await expect(counter(page)).toHaveAttribute('aria-live', 'polite');
  await next(page).click();
  await expect(counter(page)).toHaveText('2 / 4Page 2 of 4');
  await next(page).click();
  await next(page).click();
  // the End card is the last step; screen readers hear its title instead of "Page 4 of 4"
  await expect(counter(page)).toHaveText(`4 / 4${en.Book.endTitle}`);
  await expect(prev(page)).toBeEnabled();
  await expect(next(page)).toBeDisabled();
  await expect(next(page)).toBeFocused(); // still focusable, so keyboard users are not dropped out of the controls
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('.end-card')).toContainText(en.Book.endBody);
  await prev(page).click();
  await expect(counter(page)).toContainText('3 / 4');
});

test('the End card offers an e-mail naming the Book, ≥ 44×44 and reachable by keyboard', async ({ page }) => {
  await open(page, one);
  const mail = page.getByRole('link', { name: en.Book.contact });
  await expect(mail).toHaveCount(0); // hidden under the Pages until the end
  for (let i = 0; i < 3; i++) await next(page).click();
  const subject = encodeURIComponent(en.Book.contactSubject.replace('{title}', 'Книга-заглушка'));
  await expect(mail).toHaveAttribute('href', `mailto:${E2E_CONTACT}?subject=${subject}`);
  const box = (await mail.boundingBox())!;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Shift+Tab'); // from › to ‹
  await page.keyboard.press('Shift+Tab');
  await expect(mail).toBeFocused();
  // a click reaches the link through the viewer's drag handling (mailto: itself would leave the browser)
  await mail.evaluate((a) => a.addEventListener('click', (e) => { e.preventDefault(); a.dataset.clicked = ''; }));
  await mail.click();
  await expect(mail).toHaveAttribute('data-clicked');
});

/** A Book as the seed stored it (`features/books/.store`, filled by the web server's seed). */
const stored = (slug: string) =>
  (JSON.parse(readFileSync('../../features/books/.store/content/published.json', 'utf8')).books as { slug: string; tone: string; spine?: { colour: string } }[]).find(
    (b) => b.slug === slug,
  )!;
const toneOf = (slug: string) => stored(slug).tone;
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

for (const [name, path, slug, viewport] of [
  ['in a Spread, as the right Page', two, 'placeholder-two', sizes.desktop],
  ['on a phone, as the one Page', one, 'placeholder-one', sizes.phone],
] as const) {
  test(`the End card is the inside of the back cover in the Book's tone, ${name}`, async ({ page }) => {
    await open(page, path, viewport);
    // both Books are three Turns long; on a phone › is there for screen readers only (#211)
    for (let i = 0; i < 3; i++) await next(page).dispatchEvent('click');
    const card = page.locator('.end-card');
    await expect(card).toHaveAttribute('aria-hidden', 'false');
    const colours = endCardColours(toneOf(slug));
    await expect(card.locator('.end-paper')).toHaveCSS('background-color', rgb(colours['--end-paper']));
    await expect(card.getByRole('link', { name: en.Book.contact })).toHaveCSS('background-color', rgb(colours['--primary']));
    await expect(card).toContainText(en.Book.endBody);
    await expect(card).toContainText('printed as a hardcover'); // the seeded End card note, in English
    // the endpaper fills the card: the Board round it is the curl's, as round every Page
    expect(await card.locator('.end-paper').boundingBox()).toEqual(await card.boundingBox());
    // in a Spread it is the right Page: right of the Book's middle
    const [c, view] = [(await card.boundingBox())!, (await page.locator('.book-view').boundingBox())!];
    if (path === two) expect(c.x).toBeGreaterThanOrEqual(view.x + view.width / 2 - 1);
  });

  test(`the Board shows round every Page and the End card, none at the spine, ${name}`, async ({ page }) => {
    await open(page, path, viewport);
    const board = endCardColours(toneOf(slug))['--end-board'];
    for (let i = 0; i < 3; i++) {
      await turn(page, i + 1, 3);
      const p = await pageBox(page);
      const b = Math.floor(BOARD * p.width); // docs/plan.md "Book frame"
      const left = path === two ? p.x - p.width : p.x; // a Spread's left Page
      const strips = [
        { x: p.x + p.width + b * 0.25, y: p.y + p.height * 0.25, width: b * 0.5, height: p.height * 0.5 }, // outer side
        { x: p.x + p.width * 0.25, y: p.y - b * 0.75, width: p.width * 0.5, height: b * 0.5 }, // top
        { x: p.x + p.width * 0.25, y: p.y + p.height + b * 0.25, width: p.width * 0.5, height: b * 0.5 }, // bottom
        ...(path === two ? [{ x: left - b * 0.75, y: p.y + p.height * 0.25, width: b * 0.5, height: p.height * 0.5 }] : []),
      ];
      for (const strip of strips) expect(near(await mean(page, strip), board), `Turn ${i + 1}, ${JSON.stringify(strip)}`).toBe(true);
      // both Covers have a band along their spine, 14% of their width: the Board takes its colour by the spine, top and
      // bottom, either side of it in a Spread (#208)
      {
        const spineColour = stored(slug).spine!.colour;
        for (const x of [p.x + p.width * 0.02, ...(path === two ? [p.x - p.width * 0.1] : [])])
          for (const y of [p.y - b * 0.75, p.y + p.height + b * 0.25])
            expect(near(await mean(page, { x, y, width: p.width * 0.08, height: b * 0.5 }), spineColour), `Turn ${i + 1}, spine band at ${x}, ${y}`).toBe(true);
      }
      // a single Page's spine is its left edge: the background shows there, not the Board
      // (on a phone the Page fills the screen's width, #211: only the side gutter is left of it)
      const spine = Math.max(0, p.x - b * 0.75);
      if (path === one) expect(near(await mean(page, { x: spine, y: p.y + p.height * 0.25, width: Math.min(b * 0.5, p.x - spine), height: p.height * 0.5 }), board)).toBe(false);
    }
  });
}

/** A screenshot of `box` in device px, as linear RGB rows: `px[y][x] = [r, g, b]`. */
const pixels = async (page: Page, box: { x: number; y: number; width: number; height: number }) => {
  const png = (await page.screenshot({ clip: box })).toString('base64');
  return page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
    c.drawImage(img, 0, 0);
    const d = c.getImageData(0, 0, img.width, img.height).data;
    const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return Array.from({ length: img.height }, (_, y) => Array.from({ length: img.width }, (_, x) => [0, 1, 2].map((ch) => lin(d[4 * (y * img.width + x) + ch]!))));
  }, png);
};

/** A PNG of `w` × `h` px in one colour. */
const plainPng = (w: number, h: number, rgb: readonly [number, number, number]) => {
  const chunk = (type: string, data: Buffer) => {
    const c = Buffer.alloc(12 + data.length);
    c.writeUInt32BE(data.length);
    c.write(type, 4);
    data.copy(c, 8);
    c.writeUInt32BE(crc32(c.subarray(4, 8 + data.length)), 8 + data.length);
    return c;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head.set([8, 2], 8); // 8-bit RGB
  const row = Buffer.from([0, ...Array.from({ length: 3 * w }, (_, i) => rgb[i % 3]!)]);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array<Buffer>(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
};

/**
 * #207, in a Spread: the Board's width left and right of the Pages (device px, along a row across the Book at
 * mid-height), and how far the columns along the spine (2 CSS px either side) are from those 5 to 8 px away, down the
 * middle half of the Pages (linear light). With plain Pages any difference there is the spine's line.
 */
const spreadEdges = async (page: Page, hex: string) => {
  const p = await pageBox(page);
  const b = Math.floor(BOARD * p.width);
  const row = (await pixels(page, { x: p.x - p.width - 3 * b, y: p.y + p.height / 2, width: 2 * p.width + 6 * b, height: 1 }))[0]!;
  const board = row.map((c) => near(c, hex));
  const run = (from: number, step: number) => {
    let i = from;
    while (!board[i]) i += step; // the background outside the Book
    const start = i;
    while (board[i]) i += step;
    return Math.abs(i - start);
  };
  const spine = await pixels(page, { x: p.x - 8, y: p.y + p.height * 0.25, width: 16, height: p.height * 0.5 });
  const dpr = spine[0]!.length / 16;
  const cols = spine[0]!.map((_, x) => spine.reduce((s, r) => s + r[x]!.reduce((a, v) => a + v, 0), 0) / spine.length / 3);
  const at = (css: number) => cols[Math.floor((8 + css) * dpr)]!;
  const around = [-8, -7, -6, -5, 5, 6, 7].map(at);
  const base = around.reduce((a, v) => a + v, 0) / around.length;
  const seam = Math.max(...[-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((css) => Math.abs(at(css) - base)));
  return { left: run(0, 1), right: run(row.length - 1, -1), seam };
};

// 1.25: a zoomed page or a scaled screen puts the spine across a device pixel, where the line showed (#207)
for (const dpr of [1, 1.25, 2]) {
  test(`a Spread's Board is as wide on the left as on the right, and nothing marks the spine, at rest and after a Turn, DPR ${dpr} (#207)`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: sizes.desktop, deviceScaleFactor: dpr, reducedMotion: 'reduce' });
    const page = await context.newPage();
    // plain Pages (the placeholders' own border would draw a line at the spine): the Pages' shape, at the copy's size
    await page.route(/\/books\/placeholder-two\/[0-9a-f]+-(\d+)\.(webp|avif)$/, (route) => {
      const long = Number(/-(\d+)\.\w+$/.exec(route.request().url())![1]);
      return route.fulfill({ contentType: 'image/png', body: plainPng(Math.round(long * 0.75), long, [232, 228, 220]) });
    });
    await open(page, two, sizes.desktop);
    const hex = endCardColours(toneOf('placeholder-two'))['--end-board'];
    const check = async (at: string, spine = true) => {
      const e = await spreadEdges(page, hex);
      expect(Math.abs(e.left - e.right), `${at}: ${JSON.stringify(e)}`).toBeLessThanOrEqual(1);
      if (spine) expect(e.seam, `${at}: ${JSON.stringify(e)}`).toBeLessThan(0.01);
    };
    for (let i = 1; i <= 3; i++) {
      await turn(page, i, 3); // two Spreads, then the End card (a Page against the card: an edge of its own)
      if (i === 1) {
        // the spine and the Board round it, for the PR's before/after
        const p = await pageBox(page);
        await page.screenshot({ path: `screenshots/spine-dpr${dpr}.png`, clip: { x: p.x - 24, y: p.y - 24, width: 48, height: 72 } });
      }
      await check(`Turn ${i}`, i < 3);
    }
    // an animated Turn back, once it has landed: the still image is shown again under the canvas
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await prev(page).click();
    await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'true'); // the Turn is counted
    await expect(async () => {
      await expect(page.locator('.book-still')).toBeVisible(); // landed: the still image is under the canvas again
      await check('after an animated Turn');
    }).toPass();
    await context.close();
  });
}

/** Clicks › to the `n`th of `m` Turns (the last one shows the End card) and waits until it is drawn. */
const turn = async (page: Page, n: number, m: number) => {
  await next(page).dispatchEvent('click'); // on a phone › is there for screen readers only (#211)
  if (n < m) await expect(counter(page)).toContainText(`${n + 1} /`);
  else await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
  await frames(page);
};

/** An area's mean colour, linear. */
const mean = async (page: Page, box: { x: number; y: number; width: number; height: number }) => {
  const g = await grid(page, box, 4);
  return [0, 1, 2].map((ch) => g.filter((_, i) => i % 3 === ch).reduce((a, v) => a + v, 0) / (g.length / 3));
};
/** Within the Board's faint grain (up to 10% darker) of `hex`. */
const near = (lin: number[], hex: string) =>
  [1, 3, 5].every((k, ch) => {
    const v = parseInt(hex.slice(k, k + 2), 16) / 255;
    const want = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    return lin[ch]! <= want * 1.01 + 0.005 && lin[ch]! >= want * 0.88 - 0.005;
  });

test('arrow keys Turn', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText('2 / 4');
  await page.keyboard.press('ArrowLeft');
  await expect(counter(page)).toContainText('1 / 4');
});

// An animated Turn lands about 1.1 s after the click (its spring runs in real time, so a slow frame does not shorten it);
// a committed Turn is reported at the click, not after a frame draws (#142: up to 1.6 s under e2e:stress), so 500 ms is
// before the Sheet lands even on a loaded runner.
const beforeLanding = { timeout: 500 };

test('the counter follows each click on ›, before the Sheet lands', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await next(page).click();
  await expect(counter(page)).toContainText('2 / 4', beforeLanding);
  await next(page).click();
  await expect(counter(page)).toContainText('3 / 4', beforeLanding);
  await prev(page).click();
  await expect(counter(page)).toContainText('2 / 4', beforeLanding);
});

// #195: the canvas is see-through where no Sheet lies yet (the left of a Spread while the Cover Turns), so the still
// image under it must not show the Page the Turn is heading for
test('while a Sheet is in flight the still image under the canvas is hidden, from the frame the Turn is counted', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, two);
  await expect(counter(page)).toContainText('1 / ');
  await page.evaluate(() => {
    const w = window as unknown as { seen: { counted: boolean; still: boolean }[] };
    w.seen = [];
    const tick = () => {
      const counted = !!document.querySelector('.book-counter:not(:empty)')?.textContent?.startsWith('2 /');
      const still = [...document.querySelectorAll('.book-still, .book-closed')].some((e) => e.checkVisibility({ visibilityProperty: true }));
      w.seen.push({ counted, still });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await next(page).click();
  const seen = () => page.evaluate(() => (window as unknown as { seen: { counted: boolean; still: boolean }[] }).seen);
  // shown again once the Sheet lands, under the drawn canvas
  await expect.poll(async () => (await seen()).at(-1)).toEqual({ counted: true, still: true });
  expect((await seen()).find((f) => f.counted)).toEqual({ counted: true, still: false });
});

// #68: the canvas is blank until the first Page is drawn, so an End card placed under it before then shows through
for (const [kind, title, viewport] of [
  ['a one-Page Book', 'Книга-заглушка', sizes.phone],
  ['a Spread Book', 'Кніга-заглушка', sizes.desktop],
] as const) {
  test(`opening ${kind} from the Shelf with slow Page images never shows the End card before the counter`, async ({ page }) => {
    await page.setViewportSize(viewport);
    // every frame until the counter shows "1 /": is an End card on screen?
    await page.addInitScript(() => {
      const w = window as unknown as { endBeforeReady: boolean };
      w.endBeforeReady = false;
      const check = () => {
        if (document.querySelector('.book-counter:not(:empty)')?.textContent?.includes('/')) return;
        if ([...document.querySelectorAll('.end-card')].some((e) => e.checkVisibility())) w.endBeforeReady = true;
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    });
    await page.goto('/en');
    await hydrated(page);
    await page.route(/\/books\/placeholder-(one|two)\/[0-9a-f]+-\d+\.(webp|avif)$/, async (route) => {
      await new Promise((r) => setTimeout(r, 1000));
      await route.continue();
    });
    await page.getByRole('link', { name: title, exact: true }).click();
    // the Cover Turns by itself once the counter shows (#161): any step will do
    await expect(counter(page)).toContainText(' / ', { timeout: 15_000 });
    expect(await page.evaluate(() => (window as unknown as { endBeforeReady: boolean }).endBeforeReady)).toBe(false);
  });
}

test('turning onto the last Sheet disables › and shows the End card before it lands; turning back re-enables ›', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await next(page).click();
  await next(page).click();
  await expect(counter(page)).toContainText('3 / 4');
  await next(page).click();
  await expect(next(page)).toBeDisabled(beforeLanding);
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false', beforeLanding);
  await prev(page).click();
  await expect(next(page)).toBeEnabled(beforeLanding);
});

test('a drag past the middle Turns, a short drag springs back', async ({ page }) => {
  test.slow(); // two animated drags in CI's software WebGL: 20–28 s of the default 30 s
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await drag(page, 0.9, 0.7);
  await page.waitForTimeout(2000); // let the spring settle, slowly in CI
  await expect(counter(page)).toContainText('1 / 4');
  await drag(page, 0.9, 0.1);
  await expect(counter(page)).toContainText('2 / 4', { timeout: 20_000 });
});

// #69: from the middle the Page's outer edge eases to the finger; the release rule is unchanged.
// A Turn counts at release, so the counter shows each decision without waiting for the Sheet to land.
for (const [name, path, viewport, past] of [
  ['single', one, sizes.phone, 0.1],
  ['spread', two, sizes.desktop, -0.4], // past the spine, over the left Page
] as const) {
  test(`${name}: a drag from the middle of the Page past the middle Turns, a short one springs back`, async ({ page }) => {
    test.slow(); // two animated drags in CI's software WebGL
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, path, viewport);
    await drag(page, 0.6, past);
    await expect(counter(page)).toContainText('2 / 4', { timeout: 20_000 });
    await drag(page, 0.6, 0.55);
    await expect(counter(page)).toContainText('2 / 4');
  });
}

// #70: the canvas covers the screen, so a lifted Sheet is drawn over the Title rows and the ‹ › row, not cut off at
// the Book's box. On a phone the Page fills the box's width and the Sheet cannot get past it: paper does not stretch,
// so a corner stays within a Page's diagonal of the spine.
for (const [row, selector, corner] of [
  ['the Title rows', '.book-titles', 0.05],
  ['the ‹ › row', '.book-turns', 0.95],
] as const) {
  test(`a corner dragged over ${row} is drawn there`, async ({ page }) => {
    test.slow(); // an animated drag in CI's software WebGL: 22–27 s of the default 30 s
    await open(page, one);
    const box = await pageBox(page);
    const over = (await page.locator(`${selector}:visible`).boundingBox())!;
    const before = await grid(page, over);
    const y = box.y + box.height * corner;
    await page.mouse.move(box.x + box.width * 0.95, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, y, { steps: 8 }); // a Turn, not a Switch: the axis locks horizontal
    await page.mouse.move(box.x + box.width * 0.1, over.y + over.height / 2, { steps: 8 });
    // in CI's software WebGL one screenshot can take seconds: 5 s left the poll a single look (#190)
    await expect.poll(async () => meanDiff(await grid(page, over), before), { timeout: 15_000 }).toBeGreaterThan(0.02);
    await page.mouse.up();
  });
}

test('a click on the back link, over the canvas that covers the screen (#70), returns to the home screen', async ({ page }) => {
  await open(page, one, sizes.phone);
  await page.getByRole('link', { name: en.Book.back }).click();
  await expect(page).toHaveURL(/\/en$/);
});

test('reduced motion: a Turn is an instant change', async ({ page }) => {
  await open(page, one);
  await next(page).click();
  await page.waitForTimeout(100);
  const clip = await pageBox(page); // the canvas covers the screen, the ‹ › row and its transitions too (#70)
  const a = await page.screenshot({ clip });
  await page.waitForTimeout(100);
  expect((await page.screenshot({ clip })).equals(a)).toBe(true); // nothing moves any more
  await expect(counter(page)).toContainText('2 / 4');
});

test('the language switcher changes only the text: the Book, its canvas and its Page or End card stay as they are', async ({ page }) => {
  await open(page, one);
  await next(page).click();
  await expect(counter(page)).toContainText('2 / 4');
  // the Screen and the curl's canvas now; a switch that rebuilt them (a navigation, #188) would leave these behind
  const mark = () => page.evaluate(() => document.querySelectorAll('main, canvas').forEach((e) => Object.assign(e, { kept: true })));
  const kept = () =>
    page.evaluate(() => ['main', 'canvas'].map((s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).every((e) => 'kept' in e)));
  const switchTo = async (locale: 'pl' | 'en') => {
    await page.getByRole('button', { name: /: / }).click();
    await page.getByRole('menuitem', { name: endonyms[locale], exact: true }).click();
    await expect(page).toHaveURL(`/${locale}/books/placeholder-one`);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
  };
  await mark();
  await switchTo('pl');
  await expect(page.getByText('Po rosyjsku')).toBeVisible();
  await expect(counter(page)).toContainText('2 / 4');
  expect(await kept()).toEqual([true, true]);
  const nextPl = page.getByRole('button', { name: pl.Book.next });
  await nextPl.click();
  await nextPl.click();
  await expect(page.locator('.end-card:visible h2')).toHaveText(pl.Book.endTitle);
  await switchTo('en');
  await expect(page.locator('.end-card:visible h2')).toHaveText(en.Book.endTitle);
  await expect(counter(page)).toHaveText(`4 / 4${en.Book.endTitle}`);
  expect(await kept()).toEqual([true, true]);
});

test('ⓘ opens the description in a sheet; a missing language falls back to English, tagged as such', async ({ page }) => {
  await open(page, '/pl/books/placeholder-one');
  await page.getByRole('button', { name: pl.Book.info }).click();
  const sheet = page.getByRole('dialog', { name: 'Книга-заглушка' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('A placeholder Book for development.')).toHaveAttribute('lang', 'en');
  // keys while the sheet is open do not Turn, wherever focus is (it moves in a frame after the sheet opens)
  await sheet.press('ArrowRight');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('ArrowRight');
  // a Turn would show within a few frames (reduced motion)
  await page.evaluate(() => new Promise((r) => { let n = 5; const f = () => (--n ? requestAnimationFrame(f) : setTimeout(r)); requestAnimationFrame(f); }));
  await expect(counter(page)).toContainText('1 / 4');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA']) {
  for (const [size, viewport] of Object.entries(sizes)) {
    test(`Book screen screenshot: ${locale}, ${size}`, async ({ page }) => {
      await open(page, `/${locale}/books/placeholder-two`, viewport);
      await page.screenshot({ path: `screenshots/book-${locale}-${size}.png` });
    });
  }
}

// the Book frame (#154) at the Cover, a Page and the End card, for the PR's before/after
for (const size of ['phone', 'desktop'] as const) {
  test(`Book frame screenshots: ${size}`, async ({ page }) => {
    // the Shelf's Cover objects, to set beside the opened Cover (#198)
    await page.setViewportSize(sizes[size]);
    await page.goto('/en');
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished))); // the Covers' rise
    await page.screenshot({ path: `screenshots/frame-shelf-${size}.png` });
    await open(page, size === 'phone' ? one : two, sizes[size]); // both are three Turns long
    for (const [i, at] of ['cover', 'page', 'page-2', 'end'].entries()) {
      if (i) await turn(page, i, 3);
      await page.screenshot({ path: `screenshots/frame-${at}-${size}.png` });
    }
  });
}

/** A Page-sized area's colours on an n×n grid (inset from the edges), in linear light, from a screenshot. */
const grid = async (page: Page, box: { x: number; y: number; width: number; height: number }, n = 24) => {
  const inset = 0.05;
  const clip = { x: box.x + box.width * inset, y: box.y + box.height * inset, width: box.width * (1 - 2 * inset), height: box.height * (1 - 2 * inset) };
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async ([png, n]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = new OffscreenCanvas(n, n).getContext('2d')!;
    c.drawImage(img, 0, 0, n, n);
    const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return Array.from(c.getImageData(0, 0, n, n).data, lin).filter((_, i) => i % 4 !== 3);
  }, [png, n] as const);
};
const mirror = (g: number[], n = 24) => g.map((_, i) => {
  const [px, ch] = [Math.floor(i / 3), i % 3];
  return g[3 * (Math.floor(px / n) * n + (n - 1 - (px % n))) + ch]!;
});
/** Resolves after the next two animation frames: one the viewer draws in, one after it. */
const frames = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const meanDiff = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]!), 0) / a.length;

test('the last Sheet of a Spread Book has no back Page: its left half shows the last Page see-through, at rest and pressed', async ({ page }) => {
  await open(page, two); // Cover + 4 Pages: the last Sheet has a front only
  await next(page).click();
  await next(page).click();
  await expect(counter(page)).toContainText('3 / 4');
  const right = await pageBox(page);
  const last = await grid(page, right); // the last Page, flat on the right
  await next(page).click();
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
  const left = { ...right, x: right.x - right.width };
  // the Sheet's back in flight: the front mirrored, mixed with white, a little darker (DEFAULTS backWhite, backShade)
  const seeThrough = mirror(last).map((v) => (1 - DEFAULTS.backShade) * (v + (1 - v) * DEFAULTS.backWhite));
  await expect.poll(async () => meanDiff(await grid(page, left), seeThrough)).toBeLessThan(0.02);
  // a press on the left half hands the Sheet to the mesh (held, in flight), which draws its back the same way
  await page.mouse.move(left.x + left.width * 0.5, left.y + left.height * 0.5);
  await page.mouse.down();
  await frames(page); // the frame that draws the press
  expect(meanDiff(await grid(page, left), seeThrough)).toBeLessThan(0.02);
  await page.mouse.up();
  // the Book's still image under the curl, what a language switch shows until the new curl draws, matches it: no blink
  // (#188; the old sRGB opacity stand-in was 0.0045 off on these light placeholder Pages, more on darker ones)
  const curl = await grid(page, left);
  await page.addStyleTag({ content: '.book-view { visibility: hidden !important }' });
  await frames(page);
  expect(meanDiff(await grid(page, left), curl)).toBeLessThan(0.002);
});

test('a Cover wider than its Pages (placeholder-three, #67): the Book takes the Pages’ shape, the whole Cover shows (#154, #198)', async ({ page }) => {
  const three = '/en/books/placeholder-three';
  const pageAspect = 1536 / 2048; // the placeholder Pages; the Cover is 4% wider
  await open(page, three);
  const box = await pageBox(page);
  expect(box.width / box.height).toBeCloseTo(pageAspect, 2);

  // the cube's static face of that Cover, half way into a Switch from placeholder-two: the Pages keep their shape, the
  // Cover is as tall as the Board round them and keeps its own shape, nothing cropped, as the curl draws it (#198)
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, two);
  const view = (await page.locator('.book-view:visible').boundingBox())!;
  await page.mouse.move(view.x + view.width / 2, view.y + view.height * 0.8);
  await page.mouse.down();
  await page.mouse.move(view.x + view.width / 2, view.y + view.height * 0.65, { steps: 12 });
  const face = page.locator('.cube [data-face=to] .cube-page');
  await expect(face.locator('img')).toBeVisible();
  const [w, h, cw, ch] = await face.evaluate((el: HTMLElement) => {
    const cover = el.querySelector<HTMLElement>('.face-cover')!;
    return [el.offsetWidth, el.offsetHeight, cover.offsetWidth, cover.offsetHeight] as const;
  });
  expect(w / h).toBeCloseTo(pageAspect, 2);
  const board = Math.floor(BOARD * w);
  expect(ch).toBe(h + 2 * board);
  expect(cw / ch).toBeCloseTo(pageAspect * 1.04, 2);
  await page.mouse.up();
});

// #75: a corner pulled towards the spine and then away, as if tearing, took the fold radius to 0 and the flap dropped
// behind the flat part of its own Sheet. Hidden, the held frame looks like that Sheet lying flat on the right Page;
// drawn on top, the flap covers a good part of it. The mouse is held through every pose. Mean differences from the
// flat Sheet before / after the fix, at the tearing poses: right ≤ 0.003 / ≥ 0.038, left ≤ 0.24 / ≥ 0.37.
for (const [name, start, path, minDiff] of [
  // the right Page's top corner: down to the spine at half height, then down and away from it
  ['right', { x: 0.98, y: 0.02 }, [{ x: 0.15, y: 0.5 }, { x: 0.3, y: 0.7 }, { x: 0.45, y: 0.9 }], 0.012],
  // the left Page's top corner: down towards the spine, then straight down
  ['left', { x: -0.98, y: 0.02 }, [{ x: -0.15, y: 0.5 }, { x: -0.15, y: 0.9 }, { x: -0.15, y: 1.1 }, { x: -0.15, y: 1.3 }], 0.3],
] as const) {
  test(`the ${name} Page's corner pulled as if tearing stays above its Sheet (#75)`, async ({ page }) => {
    test.slow(); // a screenshot per pose in CI's software WebGL: a frame can take seconds to catch up with the mouse
    await open(page, two);
    const box = await pageBox(page);
    const coverFlat = await grid(page, box); // the Sheet the left drag lifts (the Cover's), lying flat on the right
    await next(page).click();
    await expect(counter(page)).toContainText('2 / 4');
    const flat = name === 'right' ? await grid(page, box) : coverFlat;
    const at = (p: { x: number; y: number }) => [box.x + box.width * p.x, box.y + box.height * p.y] as const;
    await page.mouse.move(...at(start));
    await page.mouse.down();
    for (const p of path) {
      await page.mouse.move(...at(p), { steps: 8 });
      await expect.poll(async () => meanDiff(await grid(page, box), flat), { message: `pulled to ${p.x}, ${p.y}`, timeout: 15_000 }).toBeGreaterThan(minDiff);
    }
    await page.mouse.up();
  });
}

// #206: the Cover held at points of a drag, for the PR's before/after of its shadow
for (const size of ['phone', 'desktop'] as const) {
  test(`Cover Turn frames: ${size}`, async ({ page }) => {
    test.slow(); // a held drag in CI's software WebGL
    await open(page, size === 'phone' ? one : two, sizes[size]);
    const box = await pageBox(page);
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.95, y);
    await page.mouse.down();
    for (const [at, to] of [['low', 0.6], ['upright', 0.1], ['over', -0.5]] as const) {
      await page.mouse.move(box.x + box.width * to, y, { steps: 8 });
      await frames(page);
      await page.screenshot({ path: `screenshots/cover-turn-${at}-${size}.png` });
      if (size === 'desktop' && at === 'low') {
        // the board's shadow on the empty left: as dark along the Board's top edge as across the Page's middle
        const b = BOARD * box.width;
        const strip = (y: number) => ({ x: box.x - box.width * 0.08, y, width: box.width * 0.05, height: b * 0.6 });
        const shaded = async () => {
          const [top, middle] = [(await mean(page, strip(box.y - b * 0.8)))[0]!, (await mean(page, strip(y)))[0]!];
          return middle < 0.8 && Math.abs(top - middle) < 0.03; // in the shadow, as dark at the top
        };
        // the pose eases to the pointer: slowly in CI's software WebGL
        await expect.poll(shaded, { timeout: 15_000 }).toBe(true);
      }
    }
    await page.mouse.up();
  });
}

// #206: closing the Cover by drag ends on the closed Book, as a fresh visit shows it: no Page on the left
test('a drag on the back of the Cover closes the Book: nothing on the left', async ({ page }) => {
  test.slow(); // an animated drag in CI's software WebGL
  await open(page, two);
  const clip = await pageBox(page);
  const left = { ...clip, x: clip.x - clip.width };
  const closed = await grid(page, left);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await next(page).click();
  await expect(counter(page)).toContainText('2 / 4');
  await expect.poll(async () => meanDiff(await grid(page, left), closed), { timeout: 15_000 }).toBeGreaterThan(0.02); // the Cover lies there
  await drag(page, -0.5, 0.9);
  await expect(counter(page)).toContainText('1 / 4', { timeout: 20_000 });
  await expect.poll(async () => meanDiff(await grid(page, left), closed), { timeout: 15_000 }).toBeLessThan(0.005);
  await page.waitForTimeout(1000);
  expect(meanDiff(await grid(page, left), closed)).toBeLessThan(0.005); // and stays so once the Sheet lands
  await page.screenshot({ path: 'screenshots/cover-closed-by-drag-desktop.png' });
});
