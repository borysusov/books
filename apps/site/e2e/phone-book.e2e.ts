import { AxeBuilder } from '@axe-core/playwright';
import be from '../messages/be.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };
import pl from '../messages/pl.json' with { type: 'json' };
import ru from '../messages/ru.json' with { type: 'json' };
import { hydrated } from './hydrated';
import { frames, pixels } from './pixels';
import { expectTexts, textsOf } from './page-texts';
import { hasEndpaper, phonePages, sidewaysPages, stored } from './stored';
import { expect, test, type Page } from './test';

// The Book on a phone (docs/plan.md "Book on a phone", #460): a finger and a window under 500 px on its shorter side. A
// small window with a mouse is no phone: its Book screen is in book-screen.e2e.ts and closed-book.e2e.ts.
const one = 'placeholder-one';
const three = 'placeholder-three'; // wide Pages, one of them with two Crops
const title = { [one]: 'Книга-заглушка', [three]: 'Ещё одна заглушка' };
const upright = { width: 390, height: 844 };
const sideways = { width: 844, height: 390 };
const small = { width: 320, height: 568 };

test.use({ hasTouch: true, isMobile: true, viewport: upright, reducedMotion: 'reduce' });

const counter = (page: Page) => page.locator('.phone-turns p');
const back = (page: Page) => page.getByRole('link', { name: en.Book.back, exact: true });
const prev = (page: Page) => page.getByRole('button', { name: en.Book.prev, exact: true });
const next = (page: Page) => page.getByRole('button', { name: en.Book.next, exact: true });
const card = (page: Page) => page.locator('.phone-view .end-card');

/** The counter's text at every step of an upright Book, the End card last. */
const steps = (slug: string, { Book } = en) => {
  const pages = phonePages(slug);
  const fill = (text: string, values: Record<string, number>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
  const all = pages.flatMap(({ parts }, i) => {
    const place = { n: i + 1, m: pages.length };
    return parts === 2
      ? [1, 2].map((part) => fill(Book.pagePart, { ...place, part, parts: 2 }))
      : [fill(Book.page, place)];
  });
  return [...all, Book.endTitle];
};

/** The Book's own address: its Pages are in once the viewer counts them. */
const open = async (page: Page, slug: string, viewport = upright, locale = 'en') => {
  await page.setViewportSize(viewport);
  await page.goto(`/${locale}/books/${slug}`);
  await hydrated(page);
  await expect(page.locator('.phone-turns button').last()).toBeEnabled({ timeout: 15_000 });
};
const tap = (page: Page, side: 'left' | 'right') => {
  const { width, height } = page.viewportSize()!;
  return page.touchscreen.tap(width * (side === 'left' ? 0.2 : 0.8), height * 0.3);
};
const toEnd = async (page: Page, slug: string) => {
  for (const text of steps(slug).slice(1)) {
    await tap(page, 'right');
    await expect(counter(page)).toHaveText(text);
  }
};
const swipe = async (page: Page, from: [number, number], to: [number, number]) => {
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  const at = (k: number) => ({
    x: width * (from[0] + (to[0] - from[0]) * k),
    y: height * (from[1] + (to[1] - from[1]) * k),
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)] });
  for (let i = 1; i <= 8; i++)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(i / 8)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
};
for (const slug of [one, three] as const)
  for (const viewport of [small, upright, sideways])
    test(`the Page fills the screen with a back button and no other control, and nothing scrolls: ${slug}, ${viewport.width}×${viewport.height} @release`, async ({
      page,
    }) => {
      await open(page, slug, viewport);
      const seen = await page.evaluate(() => ({
        controls: [...document.querySelectorAll('a, button, input, [role=button]')]
          .filter(
            (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !e.closest('[inert]'),
          )
          .map((e) => e.getAttribute('aria-label') ?? e.textContent),
        wide: [document.documentElement, document.body].map((e) => e.scrollWidth - innerWidth),
        // the page paints below the window, for Safari's bottom bar (phone-book.css `[data-bars]`)
        scrolls: getComputedStyle(document.documentElement).overflow,
      }));
      expect(seen.controls).toEqual([en.Book.back]);
      expect(seen.wide.every((past) => past <= 0)).toBe(true);
      expect(seen.scrolls).toMatch(/^(clip|hidden)$/);
      for (const layer of ['.phone-screen', '.phone-still', '.phone-view canvas']) {
        const box = (await page.locator(layer).first().boundingBox())!;
        // the canvas may reach a px past the screen, which clips it
        const past = [box.width - viewport.width, box.height - viewport.height];
        expect([box.x, box.y, ...past.map((px) => (layer.endsWith('canvas') && px === 1 ? 0 : px))], layer).toEqual([
          0, 0, 0, 0,
        ]);
      }
      // no Board, no slim row, no other Book
      await expect(page.locator('.book-screen, .book-dots, .book-counter, .book-closed')).toHaveCount(0);
      await page.mouse.wheel(0, 300);
      await swipe(page, [0.5, 0.8], [0.5, 0.2]);
      await frames(page);
      expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([0, 0]);
    });

for (const [device, viewport, touch] of [
  ['a tablet', { width: 768, height: 1024 }, true],
  ['a desktop', { width: 1280, height: 800 }, false],
  ['a laptop zoomed to 200%', { width: 640, height: 400 }, false],
  ['a narrow window with a mouse', upright, false],
] as const)
  test(`${device} keeps the Book screen it had @release`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport, hasTouch: touch, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(`/en/books/${one}`);
    await hydrated(page);
    await expect(page.locator('.book-screen')).toBeVisible();
    await expect(page.locator('.book-counter')).toContainText('1 /', { timeout: 15_000 });
    await expect(page.locator('.book-dots button')).toHaveCount(3);
    await expect(page.locator('.phone-screen')).toHaveCount(0);
    await context.close();
  });

for (const slug of [one, three] as const)
  test(`a tap Turns one Page either way, two Turns for two Crops, and stops at Page 1 and the End card: ${slug} ${slug === one ? '@keep' : '@release'}`, async ({
    page,
  }) => {
    await open(page, slug);
    const all = steps(slug);
    await expect(counter(page)).toHaveText(all[0]!);
    await tap(page, 'left');
    await swipe(page, [0.2, 0.5], [0.8, 0.5]);
    await frames(page);
    await expect(counter(page)).toHaveText(all[0]!);
    await expect(prev(page)).toBeDisabled();
    await toEnd(page, slug);
    await expect(card(page)).toHaveAttribute('aria-hidden', 'false');
    await tap(page, 'right');
    await swipe(page, [0.9, 0.1], [0.2, 0.1]); // over the card's white box, on the Page
    await frames(page);
    await expect(counter(page)).toHaveText(en.Book.endTitle);
    await expect(next(page)).toBeDisabled();
    for (const text of all.slice(0, -1).reverse()) {
      await tap(page, 'left');
      await expect(counter(page)).toHaveText(text);
    }
  });

test('a swipe Turns one Page either way; a vertical one does nothing, not a Switch @keep', async ({ page }) => {
  await open(page, one);
  const [first, second] = steps(one);
  await swipe(page, [0.8, 0.5], [0.2, 0.5]);
  await expect(counter(page)).toHaveText(second!);
  for (const to of [0.2, 0.8]) {
    await swipe(page, [0.5, 1 - to], [0.5, to]);
    await frames(page);
    await expect(counter(page)).toHaveText(second!);
    await expect(page).toHaveURL(`/en/books/${one}`);
  }
  await swipe(page, [0.2, 0.5], [0.8, 0.5]);
  await expect(counter(page)).toHaveText(first!);
});

test('where the Page leaves the screen bare, a strip in the stored colour of its edge fills it, in the still image and in the curl @film', async ({
  page,
}) => {
  const first = stored(three).pages[sidewaysPages(three)[0]![0]! - 1];
  const { from, to, spareAbove = 0.5, column } = first!.crops![0]!;
  const linear = (colour: string) =>
    [1, 3, 5].map((i) => {
      const v = parseInt(colour.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
  /** Both drawings of the open Page show `colour` at the point. */
  const shows = async (x: number, y: number, colour: string) => {
    for (const visibility of ['visible', 'hidden']) {
      await page.locator('.phone-view canvas').evaluate((c, v) => (c.style.visibility = v), visibility);
      const [[seen]] = (await pixels(page, { x, y, width: 1, height: 1 })) as [[number[]]];
      linear(colour).forEach((v, i) =>
        expect(Math.abs(seen[i]! - v), `${x},${y}, the curl ${visibility}`).toBeLessThan(0.02),
      );
    }
  };
  await open(page, three, sideways);
  await shows(60, sideways.height - 20, first!.sides![0]);
  await shows(sideways.width - 10, sideways.height - 20, first!.sides![1]);

  // upright a real Book's first Page may fill the screen, or lie by its column of words (its place: page-curl's unit tests)
  if (column) return;
  const spare = upright.height - (upright.width / (to - from)) * (first!.h / first!.w);
  await open(page, three);
  if (spare * spareAbove > 20) await shows(upright.width - 10, 5, first!.bars![0]![0]);
  if (spare * (1 - spareAbove) > 20) await shows(upright.width - 10, upright.height - 5, first!.bars![0]![1]);
});

test('a direct visit shows Page 1, and the back button leads to the Shelf from Page 1, the End card and sideways @keep', async ({
  page,
}) => {
  for (const go of [async () => {}, () => toEnd(page, one), () => page.setViewportSize(sideways)]) {
    await open(page, one);
    await expect(counter(page)).toHaveText(steps(one)[0]!);
    await go();
    await back(page).tap();
    await expect(page).toHaveURL('/en');
    await expect(page.locator('.shelf')).toBeVisible();
  }
});

test('the back button is 48×48 px, inside the safe area, and works while zoomed in @release', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, left: 47, right: 47, bottom: 34 } });
  await open(page, one);
  expect(await back(page).boundingBox()).toEqual({ x: 47, y: 59, width: 48, height: 48 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  expect(await back(page).boundingBox(), 'at 200% text').toEqual({ x: 47, y: 59, width: 48, height: 48 });
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  const touches = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...ys: number[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ys.map((y, id) => ({ x: 71, y, id })) });
  // two fingers apart, one of them on the button, which so stays in sight
  await touches('touchStart', 70, 130);
  for (let d = 40; d <= 95; d += 5) await touches('touchMove', 100 - d, 100 + d);
  await touches('touchEnd');
  await expect.poll(() => page.evaluate(() => visualViewport!.scale)).toBeGreaterThan(1.5);
  await expect(counter(page)).toHaveText(steps(one)[0]!); // a pinch Turns nothing
  await back(page).tap();
  await expect(page).toHaveURL('/en');
});

test('two fingers zoom the Page; one finger then moves the view, and Turns nothing @release', async ({ page }) => {
  await open(page, one);
  const cdp = await page.context().newCDPSession(page);
  const touches = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((x, id) => ({ x, y: 420, id })) });
  await touches('touchStart', 165, 225);
  for (let d = 40; d <= 120; d += 10) await touches('touchMove', 195 - d, 195 + d);
  await touches('touchEnd');
  const view = () => page.evaluate(() => ({ scale: visualViewport!.scale, left: visualViewport!.offsetLeft }));
  await expect.poll(async () => (await view()).scale).toBeGreaterThan(1.5);
  await expect(page.locator('.phone-screen')).toHaveAttribute('data-zoomed');
  // at the view's top a finger's pull would reload the page in Safari
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'none');
  const before = (await view()).left;
  await touches('touchStart', 300);
  for (const x of [270, 230, 190, 150, 100]) await touches('touchMove', x);
  await touches('touchEnd');
  await expect.poll(async () => (await view()).left).toBeGreaterThan(before);
  // the back button stays at its place on the glass, and as large: how far it is off, in px. Chrome rounds `pageLeft` and
  // `pageTop` to whole px, which the zoom (at most 4×) makes up to 2
  const buttonOff = () =>
    back(page).evaluate((e) => {
      const { x, y, width } = e.getBoundingClientRect();
      const { offsetLeft, offsetTop, scale } = visualViewport!;
      const off = [(x - offsetLeft) * scale - 12, (y - offsetTop) * scale - 12, width * scale - 48];
      return Math.max(...off.map(Math.abs));
    });
  await expect.poll(buttonOff).toBeLessThanOrEqual(2);
  await tap(page, 'right');
  await frames(page);
  await expect(counter(page)).toHaveText(steps(one)[0]!);
});

for (const slug of [one, three] as const)
  test(`at every stop a screen reader finds the text of the open Page, once for a Page with two Crops, and no other: ${slug} @release`, async ({
    page,
  }) => {
    await open(page, slug);
    const stops = phonePages(slug).flatMap(({ page, parts }) => (parts === 2 ? [[page], []] : [[page]]));
    for (const [i, text] of steps(slug).entries()) {
      if (i) await tap(page, 'right');
      await expect(counter(page)).toHaveText(text);
      await expectTexts(page, textsOf(slug, stops[i] ?? []), text); // the End card is real text
    }
  });

test('on its side a phone gives a screen reader both Pages of a Spread, the left first, and one wide Page @release', async ({
  page,
}) => {
  await open(page, one, sideways);
  await expectTexts(page, textsOf(one, sidewaysPages(one)[0]!));
  await tap(page, 'right');
  await expectTexts(page, textsOf(one, sidewaysPages(one)[1]!));
  await toEndByKeys(page);
  await expectTexts(page, hasEndpaper(one) ? textsOf(one, [1]) : []);
  await open(page, three, sideways);
  await expectTexts(page, textsOf(three, sidewaysPages(three)[0]!));
});

test('a screen reader finds the back button, both Turn buttons and the counter; a focused Turn button shows; axe finds no fault @release', async ({
  page,
}) => {
  const axe = async (screen: string) => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} (${v.help})`)),
      screen,
    ).toEqual([]);
  };
  await open(page, one);
  await expect(page.getByRole('heading', { level: 1, name: title[one] })).toHaveCount(1);
  await expect(counter(page)).toHaveAttribute('aria-live', 'polite');
  await axe('Page 1');
  const opacity = () => next(page).evaluate((e) => getComputedStyle(e).opacity);
  expect(await opacity()).toBe('0');
  await page.keyboard.press('Tab');
  await expect(back(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(prev(page)).toBeFocused(); // disabled on Page 1, still in the Tab order
  await page.keyboard.press('Tab');
  await expect(next(page)).toBeFocused();
  await expect.poll(opacity).toBe('1');
  await expect(next(page)).toHaveCSS('outline-style', 'solid');
  const { x, y, width, height } = (await next(page).boundingBox())!;
  expect(x >= 0 && x + width <= upright.width && y + height <= upright.height).toBe(true);
  await page.keyboard.press('Enter');
  await expect(counter(page)).toHaveText(steps(one)[1]!);
  await toEndByKeys(page);
  await axe('the End card');
});
/** To the End card by keys, from wherever the Book is. */
const toEndByKeys = (page: Page) =>
  expect(async () => {
    await page.keyboard.press('ArrowRight');
    await expect(card(page)).toHaveAttribute('aria-hidden', 'false', { timeout: 100 });
  }).toPass({ intervals: [0] });

test('the End card: text of 18 px, the address too, in a row 56 px tall, the copy icon 56×56 px, 8 px between them; a press on either never Turns @release', async ({
  page,
}) => {
  await open(page, one);
  await toEnd(page, one);
  await card(page).evaluate((e) => e.addEventListener('click', (c) => c.preventDefault())); // mailto: leaves the browser
  await expect(card(page).locator('.end-text p').first()).toHaveCSS('font-size', '18px');
  await expect(card(page).locator('.end-email')).toHaveCSS('font-size', '18px');
  const [link, copy] = [card(page).locator('.end-write'), card(page).locator('.end-copy')];
  const [l, c] = [(await link.boundingBox())!, (await copy.boundingBox())!];
  expect(l.height).toBeGreaterThanOrEqual(56);
  expect([c.width, c.height]).toEqual([56, 56]);
  expect(c.x - (l.x + l.width)).toBeGreaterThanOrEqual(8);
  for (const control of [link, copy]) {
    await control.tap();
    await frames(page);
    await expect(counter(page)).toHaveText(en.Book.endTitle);
    await expect(card(page)).toHaveAttribute('aria-hidden', 'false');
  }
});

for (const viewport of [small, upright, sideways])
  test(`the End card fits or scrolls in every Site language, at 200% text too: ${viewport.width}×${viewport.height} @release`, async ({
    page,
  }) => {
    test.slow(); // four languages
    for (const [locale, { Book }] of Object.entries({ en, ru, be, pl })) {
      await open(page, one, viewport, locale);
      await toEndByKeys(page);
      for (const text of ['100%', '200%']) {
        await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
        const where = `${locale}, ${text}`;
        const box = await card(page)
          .locator('.end-text')
          .evaluate((e) => {
            const { top, bottom, left, right } = e.getBoundingClientRect();
            const wide = [...e.querySelectorAll('*')].some((c) => c.getBoundingClientRect().right > right + 0.5);
            return {
              top,
              bottom,
              left,
              right,
              wide,
              cut: e.scrollHeight - e.clientHeight,
              y: getComputedStyle(e).overflowY,
            };
          });
        expect(box.top >= 0 && box.left >= 0, where).toBe(true);
        expect(box.bottom <= viewport.height && box.right <= viewport.width, where).toBe(true);
        expect(box.wide, `${where}: nothing past the card's side`).toBe(false);
        if (box.cut > 0) expect(box.y, `${where}: ${box.cut} px more, reached by scrolling`).toMatch(/auto|scroll/);
        const copy = card(page).getByRole('button', { name: Book.copy, exact: true });
        await copy.scrollIntoViewIfNeeded();
        const c = (await copy.boundingBox())!;
        expect(c.y >= 0 && c.y + c.height <= viewport.height, `${where}: the copy icon can be reached`).toBe(true);
        const l = (await card(page).locator('.end-write').boundingBox())!;
        expect(l.x + l.width <= c.x || l.y + l.height <= c.y, `${where}: the two do not overlap`).toBe(true);
      }
      await page.evaluate(() => (document.documentElement.style.fontSize = ''));
    }
  });

test('a finger may pan the End card’s text only where it overflows, so none pulls the page down; a swipe over it Turns back @release', async ({
  page,
}) => {
  await open(page, one);
  await toEndByKeys(page);
  const text = card(page).locator('.end-text');
  // Safari pulls and reloads a page whose touch-action lets a finger pan it; no browser here does, so the rule is tested
  await expect(text).toHaveCSS('touch-action', 'pinch-zoom');
  await page.evaluate(() => (document.documentElement.style.fontSize = '300%'));
  await expect(text).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  await expect(text).toHaveCSS('overscroll-behavior-y', 'contain');
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  await expect(text).toHaveCSS('touch-action', 'pinch-zoom');
  await swipe(page, [0.3, 0.5], [0.8, 0.5]);
  await expect(counter(page)).toHaveText(steps(one).at(-2)!);
});

test('a finger scrolls an End card too tall for the screen, and Turns nothing @release', async ({ page }) => {
  await open(page, one, small);
  await toEndByKeys(page);
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await swipe(page, [0.5, 0.6], [0.5, 0.3]);
  await expect
    .poll(() =>
      card(page)
        .locator('.end-text')
        .evaluate((e) => e.scrollTop),
    )
    .toBeGreaterThan(50);
  await expect(counter(page)).toHaveText(en.Book.endTitle);
});

// ---------- the Opening (#472, #511) ----------

type Seen = { names: string[]; done: boolean };
type Recorded = { seen: Seen[]; layers: number };
/** Each View Transition a Visitor sees, by its groups, and how many times a Book has opened or closed in its layer. */
const record = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as Recorded;
    Object.assign(w, { seen: [], layers: 0 });
    new MutationObserver((changes) => {
      for (const { removedNodes } of changes)
        for (const e of removedNodes) if (e instanceof HTMLElement && e.matches('.book-opens[data-seen]')) w.layers++;
    }).observe(document, { childList: true, subtree: true });
    const start = Document.prototype.startViewTransition;
    Document.prototype.startViewTransition = function (this: Document, arg: Parameters<typeof start>[0]) {
      const t = start.call(this, arg);
      const run: Seen = { names: [], done: false };
      w.seen.push(run);
      void t.ready.then(() => {
        const group = /^::view-transition-(?:group|new)\((.+)\)$/; // one that only comes has no group of its own to move
        run.names = document
          .getAnimations()
          .flatMap((a) => (a.effect as KeyframeEffect).pseudoElement?.match(group)?.[1] ?? []);
      });
      void t.finished.finally(() => (run.done = true));
      return t;
    };
  });
const recorded = (page: Page) =>
  page.evaluate(() => {
    const { seen, layers } = window as unknown as Recorded;
    return { seen, layers };
  });
/** The View Transition that `act` starts, once it is over. */
const during = async (page: Page, act: () => Promise<unknown>) => {
  const n = (await recorded(page)).seen.length;
  await act();
  await expect.poll(async () => (await recorded(page)).seen[n]?.done, { timeout: 20_000 }).toBe(true);
  return (await recorded(page)).seen[n]!;
};
/** `act` opens or closes the Book in its layer, which is gone again. */
const moves = async (page: Page, act: () => Promise<unknown>) => {
  const { layers } = await recorded(page);
  await act();
  await expect.poll(async () => (await recorded(page)).layers, { timeout: 20_000 }).toBe(layers + 1);
};
const cover = (page: Page, slug: keyof typeof title) => page.getByRole('link', { name: title[slug] });
/** The Shelf, ready for a tap on this Book's Cover. */
const shelf = async (page: Page, slug: keyof typeof title) => {
  await page.goto('/en');
  await hydrated(page);
  await cover(page, slug).evaluate((e) => e.scrollIntoView({ behavior: 'instant', inline: 'start', block: 'nearest' }));
};
const inSight = async (page: Page, slug: keyof typeof title) => {
  const { x, width } = (await cover(page, slug).locator('picture').boundingBox())!;
  return x >= 0 && x + width <= upright.width;
};

test.describe('with motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  for (const slug of [one, three] as const)
    test(`a tap opens the Book on the full-screen Page 1, with no Cover Turn after it: ${slug} @release`, async ({
      page,
    }) => {
      await record(page);
      await shelf(page, slug);
      await moves(page, () => cover(page, slug).tap());
      await expect(page).toHaveURL(`/en/books/${slug}`);
      expect(await page.locator('.phone-still').boundingBox()).toEqual({ x: 0, y: 0, ...upright });
      // Page 1 stays: no Turn runs by itself
      await expect(next(page)).toBeEnabled({ timeout: 15_000 });
      await frames(page);
      await expect(counter(page)).toHaveText(steps(slug)[0]!);
      await expect(page.locator('.phone-still')).toBeVisible(); // hidden while a Page Turns
    });

  for (const slug of [one, three] as const)
    test(`the back button closes the Book onto its Cover on the Shelf, and the browser's Back returns there: ${slug} @release`, async ({
      page,
    }) => {
      await record(page);
      const tapBack = () => back(page).tap();
      for (const leave of [tapBack, () => page.goBack()]) {
        await shelf(page, slug);
        await moves(page, () => cover(page, slug).tap());
        await expect(next(page)).toBeEnabled({ timeout: 15_000 });
        await tap(page, 'right');
        await expect(counter(page)).toHaveText(steps(slug)[1]!);
        if (leave === tapBack) await moves(page, leave);
        else await leave(); // the browser's own Back shows the Shelf at once, as on a desktop
        await expect(page).toHaveURL('/en');
        await expect.poll(() => inSight(page, slug)).toBe(true);
        await expect(cover(page, slug)).toBeVisible(); // in its place again
      }
    });

  test("the bars take the Page's colours as the Book opens, with the back button in sight, and the site's as it closes @film", async ({
    page,
  }) => {
    const bars = () =>
      page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        return {
          top: root.backgroundColor,
          bottom: root.getPropertyValue('--bar-bottom'),
          // Safari takes these before the root's colour
          body: getComputedStyle(document.body).backgroundColor,
          fixed: [...document.querySelectorAll('body *')].filter(
            (e) => getComputedStyle(e).position === 'fixed' && e.checkVisibility(),
          ).length,
        };
      });
    const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
    await record(page);
    await shelf(page, one);
    const site = (await bars()).body;
    await moves(page, () => cover(page, one).tap());
    const [top, bottom] = stored(one).pages[phonePages(one)[0]!.page - 1]!.bars![0]!;
    await expect.poll(bars).toEqual({ top: rgb(top), bottom: rgb(bottom), body: 'rgba(0, 0, 0, 0)', fixed: 0 });
    await moves(page, () => back(page).tap());
    await expect(page.locator('html')).not.toHaveAttribute('data-bars');
    expect(await bars()).toMatchObject({ top: site, bottom: site, body: site });
  });

  // Safari misplaces a View Transition's picture by what a positioned descendant has outside it (phone-book.css `.phone-page`)
  for (const slug of [one, three] as const)
    test(`nothing positioned reaches out of the Cover or the open Page: ${slug} @release`, async ({ page }) => {
      await shelf(page, slug);
      const outside = (selector: string) =>
        page
          .locator(selector)
          .first()
          .evaluate((host) => {
            const { left, top, right, bottom } = host.getBoundingClientRect();
            return [...host.querySelectorAll('*')].filter((e) => {
              if (getComputedStyle(e).position === 'static') return false;
              const r = e.getBoundingClientRect();
              return r.left < left - 1 || r.top < top - 1 || r.right > right + 1 || r.bottom > bottom + 1;
            }).length;
          });
      expect(await outside('.shelf picture')).toBe(0);
      await expect
        .poll(() =>
          page
            .locator('.shelf picture')
            .first()
            .evaluate((e) => getComputedStyle(e, '::before').scale),
        )
        .toBe('none');
      await cover(page, slug).tap();
      await expect(next(page)).toBeEnabled({ timeout: 15_000 });
      expect(await outside('.phone-still')).toBe(0);
      await expect(page.locator('.phone-still .phone-page').first()).toHaveCSS('overflow', 'hidden');
    });

  test('from a direct visit too, the Book closes, and the Shelf comes back at it @release', async ({ page }) => {
    await record(page);
    await open(page, three);
    await moves(page, () => back(page).tap());
    await expect(page).toHaveURL('/en');
    await expect.poll(() => inSight(page, three)).toBe(true);
  });

  test('on a direct visit the Cover it goes back to is loaded before the back button is pressed (#486) @release', async ({
    page,
  }) => {
    const loaded = new Set<string>();
    page.on('requestfinished', (r) => loaded.add(r.url()));
    await open(page, one);
    await expect(next(page)).toBeEnabled({ timeout: 15_000 });
    await expect.poll(() => [...loaded].some((url) => url.includes(stored(one).cover.hash))).toBe(true);
    const before = new Set(loaded);
    await back(page).tap();
    await expect(page).toHaveURL('/en');
    const copy = await cover(page, one).evaluate((el) => el.querySelector('img')!.currentSrc);
    expect(before).toContain(copy); // the very copy the Shelf shows
    await expect(cover(page, one).locator('img')).toHaveCount(1); // the one that stood in for it is gone again
  });

  test("on a slow line Page 1's blur stands in until its picture is in @film", async ({ page }) => {
    await record(page);
    // no Page picture comes until it is let through; the Covers do
    const pages = stored(one).pages.map((p) => p.hash);
    let release!: () => void;
    const line = new Promise<void>((done) => (release = done));
    await page.route(
      (url) => pages.some((hash) => url.pathname.includes(hash)),
      async (route) => {
        await line;
        await route.continue();
      },
    );
    await shelf(page, one);
    const first = page.locator('.phone-still .phone-page').first();
    await moves(page, async () => {
      await cover(page, one).tap();
      await expect(page).toHaveURL(`/en/books/${one}`);
      await expect(first).toHaveCSS('background-image', /^url\("data:image\/webp/);
      expect(await first.boundingBox()).toEqual({ x: 0, y: 0, ...upright });
      // the same blur in the layer over it, which goes only once the picture is in
      await expect(page.locator('.book-opens[data-seen]')).toHaveCount(1);
      release();
    });
    await expect(next(page)).toBeEnabled({ timeout: 15_000 });
    await expect
      .poll(() =>
        first
          .locator('img')
          .last()
          .evaluate((e: HTMLImageElement) => e.complete && e.naturalWidth > 0),
      )
      .toBe(true);
  });
});

test('reduced motion: the Page and the Shelf crossfade, and nothing grows or shrinks @release', async ({ page }) => {
  await record(page);
  await shelf(page, one);
  for (const act of [() => cover(page, one).tap(), () => back(page).tap()]) {
    const { names } = await during(page, act);
    expect(names.filter((n) => n.startsWith('cover-'))).toEqual([]);
  }
  await expect(page).toHaveURL('/en');
});

// for a PR's before/after (AGENTS.md)
test('screenshots', { tag: '@screenshots' }, async ({ page }) => {
  test.slow();
  const shot = (name: string) => page.screenshot({ path: `screenshots/phone-book-${name}.png` });
  for (const [size, viewport] of Object.entries({ upright, sideways }))
    for (const slug of [one, three]) {
      await open(page, slug, viewport);
      await tap(page, 'right');
      await tap(page, 'right');
      await frames(page);
      await shot(`${slug}-${size}`);
      await toEndByKeys(page);
      await frames(page);
      await shot(`${slug}-${size}-end`);
    }
});
