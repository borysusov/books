import { AxeBuilder } from '@axe-core/playwright';
import be from '../messages/be.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };
import pl from '../messages/pl.json' with { type: 'json' };
import ru from '../messages/ru.json' with { type: 'json' };
import { counter, visit } from './book';
import { liesStill } from './cube';
import { hydrated } from './hydrated';
import { frames } from './pixels';
import { stepAt } from './stored';
import { expect, test, type Page } from './test';

// The hint that a Page can be pulled (docs/plan.md "Pull hint", #475): a corner that lifts by itself with a few words when
// a Book opens (#477), and the corner under a mouse (#478). When it comes and what stops it are unit tests (PullHint.test.tsx).
// In every other spec no corner lifts by itself, and there are no words (test.ts).
const one = 'placeholder-one';
const desktop = { width: 1280, height: 800 };
const phone = { width: 390, height: 844 };
const small = { width: 320, height: 568 };
const sideways = { width: 844, height: 390 };
const touch = { hasTouch: true, isMobile: true, viewport: phone };

test.use({ pullHint: true, viewport: desktop, reducedMotion: 'no-preference' });

type Seen = 'lifts' | 'lies flat' | 'words' | 'fading' | 'gone';
/** Writes down what the hint does, from the page's start: a short motion is over before a slow machine can ask. */
const record = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { seen: Seen[] };
    w.seen = [];
    const now = { lifted: false, words: false, leaving: false };
    new MutationObserver(() => {
      const is = {
        lifted: !!document.querySelector('[data-lifted]'),
        words: !!document.querySelector('.pull-hint'),
        leaving: !!document.querySelector('[data-hint=leaving]'),
      };
      if (is.lifted !== now.lifted) w.seen.push(is.lifted ? 'lifts' : 'lies flat');
      if (is.words && !now.words) w.seen.push('words');
      if (is.leaving && !now.leaving) w.seen.push('fading');
      if (!is.words && now.words) w.seen.push('gone');
      Object.assign(now, is);
    }).observe(document, { subtree: true, childList: true, attributeFilter: ['data-lifted', 'data-hint'] });
  });
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen[] }).seen);
const words = (page: Page) => page.locator('.pull-hint');
const lifted = (page: Page) => page.locator('[data-lifted]');
const slow = { timeout: 20_000 }; // CI draws in software
const count = async (page: Page, what: Seen) => (await seen(page)).filter((s) => s === what).length;

/** The words, once they are in, never fade: a slow machine has the time to measure them. */
const wordsStay = (page: Page) =>
  page.addInitScript(() => {
    const later = window.setTimeout;
    const WORDS_MS = 4000; // PullHint.tsx
    window.setTimeout = ((f: () => void, ms?: number) => (ms === WORDS_MS ? 0 : later(f, ms))) as typeof setTimeout;
  });

/** By its address, on the Cover, then Turned to the first open Page. */
const openByAddress = async (page: Page, locale = 'en') => {
  await visit(page, `/${locale}/books/${one}`);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toHaveText(new RegExp(`^${stepAt(2, one)}`), slow);
};
/** The open Page as a phone shows it, at once. */
const openPhone = async (page: Page, locale = 'en', slug = one) => {
  await page.goto(`/${locale}/books/${slug}`);
  await hydrated(page);
  await expect(page.locator('.phone-turns button').last()).toBeEnabled(slow);
};
/** The open Spread's box on the screen: its Pages, without the Board. */
const spreadBox = async (page: Page) => (await page.locator('.book-still .cube-page').first().boundingBox())!;

test('a press where the words stand reaches what lies under them @release', async ({ page }) => {
  await openByAddress(page);
  await expect(words(page)).toBeVisible(slow);
  const through = await words(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!at && !at.closest('.pull-hint, .book-hint');
  });
  expect(through).toBe(true);
});

/** The words lie whole inside the screen, clear of every control. */
const wordsFit = async (page: Page, control: string) => {
  const { r, screen, controls } = await words(page).evaluate((el, control) => {
    const box = ({ left, top, right, bottom }: DOMRect) => ({ left, top, right, bottom });
    return {
      r: box(el.getBoundingClientRect()),
      screen: { w: innerWidth, h: innerHeight },
      controls: [...document.querySelectorAll(control)]
        .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        .map((e) => box(e.getBoundingClientRect())),
    };
  }, control);
  expect(r.left).toBeGreaterThanOrEqual(0);
  expect(r.top).toBeGreaterThanOrEqual(0);
  expect(r.right).toBeLessThanOrEqual(screen.w);
  expect(r.bottom).toBeLessThanOrEqual(screen.h);
  expect(controls.length).toBeGreaterThan(0);
  for (const c of controls)
    expect(
      c.right <= r.left || c.left >= r.right || c.bottom <= r.top || c.top >= r.bottom,
      JSON.stringify([c, r]),
    ).toBe(true);
};

for (const [locale, { Book }] of Object.entries({ en, ru, be, pl })) {
  test(`the words are right and clear of the controls on a desktop, reduced motion lifts no corner: ${locale} @release`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await record(page);
    await wordsStay(page);
    await openByAddress(page, locale);
    await expect(words(page)).toHaveText(Book.pullHint, slow);
    await wordsFit(page, '.book-screen :is(a, button, .book-counter)');
    expect(await seen(page)).toEqual(['words']);
  });
}

test('a screen reader finds no hint, and the axe check passes while it shows @release', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await wordsStay(page);
  await openByAddress(page);
  await expect(words(page)).toBeVisible(slow);
  expect(await page.locator('main').filter({ visible: true }).ariaSnapshot()).not.toContain(en.Book.pullHint);
  const { violations } = await new AxeBuilder({ page })
    .include('.book-main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);
  await expect(words(page)).toBeVisible();
});

test.describe('on a phone', () => {
  test.use(touch);

  test('Page 1 lifts its corner with the words; a swipe that falls back is a pull, a tap is none @release', async ({
    page,
  }) => {
    await record(page);
    await openPhone(page);
    await expect(words(page)).toHaveText(en.Book.pullHint, slow);
    await expect.poll(() => seen(page), slow).toContain('lifts');
    await page.touchscreen.tap(320, 300);
    await expect(page.locator('.phone-turns p')).toContainText('2', slow);
    await expect(words(page)).toHaveCount(0, slow);
    expect(await page.evaluate(() => localStorage.length)).toBe(0);

    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: 400 }] });
    await send('touchStart', 340);
    for (const x of [320, 300, 320, 335]) await send('touchMove', x);
    await send('touchEnd');
    await expect.poll(() => page.evaluate(() => localStorage.length)).toBe(1);
    await openPhone(page); // `record` runs in every document
    await expect.poll(() => seen(page), slow).toContain('lifts');
    expect(await count(page, 'words')).toBe(0);
  });

  test('a tap on the words Turns the Page under them @release', async ({ page }) => {
    await wordsStay(page);
    await page.setViewportSize(sideways); // they stand on its right half
    await openPhone(page);
    await expect(words(page)).toBeVisible(slow);
    const r = (await words(page).boundingBox())!;
    await page.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await expect(page.locator('.phone-turns p')).toContainText('2', slow);
  });

  for (const viewport of [small, phone, sideways])
    test(`the words are right and clear of the back button at ${viewport.width}×${viewport.height} @release`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await wordsStay(page);
      await page.setViewportSize(viewport);
      for (const [locale, { Book }] of Object.entries({ en, ru, be, pl }))
        for (const slug of locale === 'be' ? [one, 'placeholder-three'] : [one]) {
          await openPhone(page, locale, slug); // the longest words also on a wide Book
          await expect(words(page)).toHaveText(Book.pullHint, slow);
          await wordsFit(page, '.phone-back');
        }
    });
});

test.describe('with a mouse, also after the first pull', () => {
  test.use({ pullHint: false });
  /** The hand the browser shows under the mouse, open or closed; '' for any other pointer. */
  const cursor = (page: Page) =>
    page.evaluate(() => {
      const under = [...document.querySelectorAll(':hover')].at(-1);
      const { cursor } = getComputedStyle(under ?? document.body);
      return cursor.startsWith('grab') ? cursor : '';
    });

  test('near a Page’s outer edge its corner lifts and stays up; it lies down when the mouse leaves the edge or the window @release', async ({
    page,
  }) => {
    await openByAddress(page);
    const p = await spreadBox(page);
    await page.mouse.move(p.x + p.width - 20, p.y + p.height - 60);
    await expect(lifted(page)).toHaveCount(1, slow);
    expect(await cursor(page)).toBe('grab');
    await page.mouse.move(p.x + p.width * 0.75, p.y + p.height / 2);
    await expect(lifted(page)).toHaveCount(0, slow);
    expect(await cursor(page)).toBe('grab');
    await page.mouse.move(p.x + p.width - 20, p.y + 60);
    await expect(lifted(page)).toHaveCount(1, slow);
    await page.locator('.book-view:visible').dispatchEvent('pointerleave', { pointerType: 'mouse' }); // out of the window
    await expect(lifted(page)).toHaveCount(0, slow);
    await expect(counter(page)).toHaveText(new RegExp(`^${stepAt(2, one)}`));
    await page.mouse.move(p.x + p.width / 2, p.y - 30); // beside the Book
    expect(await cursor(page)).toBe('');
  });

  test('a click on a lifted corner Turns, a drag from it pulls the Page over with a closed hand @release', async ({
    page,
  }) => {
    await openByAddress(page);
    const p = await spreadBox(page);
    const corner = [p.x + p.width - 20, p.y + p.height - 40] as const;
    await page.mouse.move(...corner);
    await expect(lifted(page)).toHaveCount(1, slow);
    await page.mouse.click(...corner); // both at once: a press that a slow frame draws out is no click
    await expect(counter(page)).toHaveText(new RegExp(`^${stepAt(3, one)}`), slow);
    await liesStill(page);
    await page.mouse.move(corner[0] - 1, corner[1]);
    await expect(lifted(page)).toHaveCount(1, slow);
    await page.mouse.down();
    await page.mouse.move(p.x + p.width * 0.6, corner[1], { steps: 3 });
    expect(await cursor(page)).toBe('grabbing');
    await page.mouse.move(p.x + p.width * 0.1, corner[1], { steps: 3 });
    await page.mouse.up();
    await expect(counter(page)).toHaveText(new RegExp(`^${stepAt(4, one)}`), slow);
    expect(await cursor(page)).toBe('grab');
  });

  test('reduced motion: the open hand, but no lift @release', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await record(page);
    await openByAddress(page);
    const p = await spreadBox(page);
    await page.mouse.move(p.x + p.width - 20, p.y + p.height - 60);
    await page.mouse.move(p.x + p.width - 22, p.y + p.height - 62);
    expect(await cursor(page)).toBe('grab');
    await frames(page);
    expect(await seen(page)).toEqual([]);
  });

  test.describe('by touch', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 768, height: 1024 } });
    test('a finger on a Page’s corner lifts nothing; its tap Turns @release', async ({ page }) => {
      await record(page);
      await visit(page, `/en/books/${one}`);
      await page.keyboard.press('ArrowRight');
      await expect(counter(page)).toHaveText(/^2 /, slow);
      await liesStill(page);
      const p = await spreadBox(page);
      await page.touchscreen.tap(p.x + p.width - 20, p.y + p.height - 60);
      await expect(counter(page)).toHaveText(/^3 /, slow);
      await liesStill(page);
      expect(await seen(page)).toEqual([]);
    });
  });
});
