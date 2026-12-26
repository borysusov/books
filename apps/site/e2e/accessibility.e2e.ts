import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import pl from '../messages/pl.json' with { type: 'json' };
import { endonyms } from '../src/i18n/routing';
import { visit } from './book';
import { landed } from './cube';
import { hydrated } from './hydrated';
import { expectTexts, textsOf } from './page-texts';
import { hasEndpaper, stored } from './stored';

// the placeholder Books in Shelf order, each Title in its Book language
const shelf = [
  { title: 'Книга-заглушка', lang: 'ru' },
  { title: 'Кніга-заглушка', lang: 'be' },
  { title: 'Ещё одна заглушка', lang: 'ru' },
];
const sizes = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };

test.use({ reducedMotion: 'reduce' });

const openHome = async (page: Page) => {
  await page.goto('/en');
  await hydrated(page);
};
const openBook = (page: Page) => visit(page, '/en/books/placeholder-one');
const openEndCard = async (page: Page) => {
  await openBook(page);
  await expect(async () => {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.book-view .end-card')).toHaveAttribute('aria-hidden', 'false', { timeout: 500 });
  }).toPass();
};
const language = (page: Page) => page.getByRole('button', { name: /: (English, EN|Polski, PL)$/ });

for (const [screen, open] of [
  ['the home screen', openHome],
  ['the Book screen', openBook],
] as const)
  test(`a language chosen with Enter on ${screen} leaves focus on the menu's button @release`, async ({ page }) => {
    await open(page);
    await language(page).focus();
    await page.keyboard.press('Enter');
    const polish = page.getByRole('menuitem', { name: endonyms.pl });
    await expect(page.getByRole('menuitem', { name: endonyms.en })).toBeVisible();
    await expect(async () => {
      await page.keyboard.press('ArrowDown');
      await expect(polish).toBeFocused({ timeout: 200 });
    }).toPass();
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('button', { name: `${pl.LanguageSwitcher.label}: ${endonyms.pl}` })).toBeFocused();
  });

test('every control on the home screen, Book info and the language menu shows the one focus ring @release', async ({
  page,
}) => {
  await openHome(page);
  /** The outline of the focused element, or of the icon in it that carries the ring. */
  const ring = () =>
    page.evaluate(() => {
      const el = document.activeElement!;
      const drawn = [el, ...el.querySelectorAll('svg')].map((e) => getComputedStyle(e));
      return drawn.filter((s) => s.outlineStyle !== 'none').map((s) => `${s.outlineWidth} ${s.outlineColor}`);
    });
  const blue = ['2px rgb(0, 113, 227)'];
  const stops = page.locator('a[href]:not([tabindex="-1"]), button');
  for (let i = 0; i < (await stops.count()); i++) {
    await page.keyboard.press('Tab');
    await expect(stops.nth(i)).toBeFocused();
    await expect.poll(ring, `Tab stop ${i + 1}`).toEqual(blue); // a button's colour fades in
  }
  await language(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  await expect.poll(ring, 'a language').toEqual(blue);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: en.Book.info }).first().focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: en.Book.close }).focus();
  await expect.poll(ring, '✕').toEqual(blue);
});

test('the back arrow’s focus ring is whole on a phone, upright and on its side @release', async ({ page }) => {
  for (const viewport of [sizes.phone, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    await openBook(page);
    await page.keyboard.press('Tab');
    const back = page.getByRole('link', { name: en.Book.back });
    await expect(back).toBeFocused();
    const { top, left } = await back.evaluate((el) => {
      const { outlineWidth, outlineOffset } = getComputedStyle(el);
      const reach = parseFloat(outlineWidth) + parseFloat(outlineOffset);
      const box = el.getBoundingClientRect();
      return { top: box.top - reach, left: box.left - reach };
    });
    expect(Math.min(top, left), `${viewport.width}×${viewport.height}`).toBeGreaterThanOrEqual(0);
  }
});

test('the End card’s link and copy icon each have the one focus ring, whole and at least 3:1 on the white card @release', async ({
  page,
}) => {
  await openEndCard(page);
  for (const part of ['.end-write', '.end-copy']) {
    await page.keyboard.press('Shift'); // the keyboard in use, so a focus shows its ring
    const control = page.locator(`.book-view .end-card ${part}`);
    await control.focus();
    const ring = () =>
      control.evaluate((el) => {
        // any CSS colour as the sRGB a canvas paints, and its WCAG luminance
        const luminance = (colour: string) => {
          const context = document.createElement('canvas').getContext('2d')!;
          context.fillStyle = colour;
          context.fillRect(0, 0, 1, 1);
          const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map((v) =>
            v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
          );
          return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
        };
        const { outlineStyle, outlineWidth, outlineOffset, outlineColor, boxShadow } = getComputedStyle(el);
        const card = el.closest('.end-text')!;
        const [dark, light] = [outlineColor, getComputedStyle(card).backgroundColor]
          .map(luminance)
          .sort((a, b) => a - b);
        const [c, e] = [card, el].map((of) => of.getBoundingClientRect()) as [DOMRect, DOMRect];
        const reach = [e.left - c.left, c.right - e.right, e.top - c.top, c.bottom - e.bottom];
        return {
          line: `${outlineStyle} ${outlineWidth} ${outlineColor}`,
          whole: reach.every((side) => side >= parseFloat(outlineWidth) + parseFloat(outlineOffset)),
          contrast: (light! + 0.05) / (dark! + 0.05) >= 3,
          // Tailwind leaves see-through shadows of no size: a second ring would have a spread
          shadow: /[1-9]\d*px/.test(boxShadow),
        };
      });
    await expect
      .poll(ring, part)
      .toEqual({ line: 'solid 2px rgb(0, 113, 227)', whole: true, contrast: true, shadow: false });
  }
});

test('each ⓘ on the Shelf is named after its Book, the Title in its own language @release', async ({ page }) => {
  await openHome(page);
  const buttons = page.getByRole('list').getByRole('button');
  await expect(buttons).toHaveCount(shelf.length);
  for (const [i, { title, lang }] of shelf.entries()) {
    await expect(buttons.nth(i)).toHaveAccessibleName(`${en.Book.info}, ${title}`);
    await expect(buttons.nth(i).getByText(title, { exact: true })).toHaveAttribute('lang', lang);
  }
});

test('with forced colours on, the current Book dot is full and the others are rings @release', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openBook(page);
  const dots = await page.locator('.book-dots .dot').evaluateAll((els) =>
    els.map((el) => {
      const { backgroundColor, borderTopColor } = getComputedStyle(el);
      return {
        current: !!el.closest('[aria-current=true]'),
        full: backgroundColor === borderTopColor,
        seen: borderTopColor !== getComputedStyle(document.body).backgroundColor,
      };
    }),
  );
  expect(dots).toEqual(shelf.map((_, i) => ({ current: i === 0, full: i === 0, seen: true })));
});

for (const [slug, viewport, locale] of [
  ['placeholder-one', sizes.desktop, 'en'],
  ['placeholder-three', sizes.desktop, 'be'],
  ['placeholder-two', sizes.phone, 'pl'], // one Page at a time
] as const)
  test(`after every Turn a screen reader finds the texts of the open Pages after the › button, and no other: ${slug}, ${viewport.width}×${viewport.height}, ${locale} @release`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await visit(page, `/${locale}/books/${slug}`);
    const last = stored(slug).pages.length;
    const numbers = Array.from({ length: last }, (_, i) => i + 1);
    const spread = viewport === sizes.desktop;
    // a Preview is whole Spreads, so beside the End card lies the endpaper's left half, the first Page (#459), or a Page seen through
    const steps: (number | 'back')[][] = [
      [0],
      ...(spread ? numbers.filter((n) => n % 2).map((n) => [n, n + 1]) : numbers.map((n) => [n])),
      spread && hasEndpaper(slug) ? [1] : [],
      ['back'],
    ];
    const turnTo = async (i: number) => {
      const step = `step ${i + 1}`;
      await expect(page.locator('.book-counter'), step).toContainText(`${i + 1} /`);
      await expectTexts(page, textsOf(slug, steps[i]!, locale), step);
    };
    await turnTo(0);
    for (let i = 1; i < steps.length; i++) {
      await page.keyboard.press('ArrowRight');
      await turnTo(i);
    }
    await page.keyboard.press('ArrowLeft');
    await turnTo(steps.length - 2);
  });

test('after an Opening and after a Switch a screen reader finds the texts of the Book on the screen, and no other @release', async ({
  page,
}) => {
  await openHome(page);
  await page.getByRole('link', { name: shelf[0]!.title }).click();
  // the Cover Turns by itself (#161)
  await expect(page.locator('.book-counter:visible')).toContainText('2 /', { timeout: 15_000 });
  await expectTexts(page, textsOf('placeholder-one', [1, 2]));
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await landed(page);
  await expectTexts(page, textsOf('placeholder-two', [0]));
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL('/en/books/placeholder-one');
  await landed(page);
  await expectTexts(page, textsOf('placeholder-one', [1, 2]));
});

/** What axe may not fail on: the rule, and why. A fault another ticket fixes carries that ticket's number. */
const IGNORED: Record<string, string> = {};

const screens: Record<string, (page: Page) => Promise<void>> = {
  'the home screen': openHome,
  'the Book info': async (page) => {
    await openHome(page);
    await page.getByRole('button', { name: en.Book.info }).first().click();
    await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
  },
  'the language menu': async (page) => {
    await openHome(page);
    await language(page).click();
    await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
  },
  'the Book screen': openBook,
  'the End card': openEndCard,
};
for (const [name, open] of Object.entries(screens))
  for (const [size, viewport] of Object.entries(sizes))
    test(`axe finds no WCAG 2.2 AA fault on ${name}, ${size} @release`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await open(page);
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .disableRules(Object.keys(IGNORED))
        .analyze();
      const found = violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} (${v.help})`));
      expect(found).toEqual([]);
    });
