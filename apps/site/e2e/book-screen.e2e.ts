import { expect, test, type Page } from './test';
import be from '../messages/be.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };
import pl from '../messages/pl.json' with { type: 'json' };
import ru from '../messages/ru.json' with { type: 'json' };
import { E2E_CONTACT, E2E_GPU } from '../playwright.config';
import { endonyms } from '../src/i18n/routing';
import { contrast, hex } from '@books/books';
import { DEFAULTS } from '@books/page-curl';
import { BOARD, COVER_SPINE, coverWidth } from '@books/page-curl/frame';
import { EDGE, JOINT, PAGES_SHADOW } from '@books/page-curl/look';
import { counter, visit } from './book';
import { closedBook, closedPlaces, openBackCover, openCover, pageBox, visible } from './closed-book';
import { landed, liesStill, pressAt } from './cube';
import { hydrated } from './hydrated';
import { frames, PLAIN, pixels, plainPictures, plainPng, type Outline } from './pixels';
import { endStep, hasEndpaper, stepAt, steps, stored } from './stored';

// The placeholder Books from `features/books/scripts/seed.ts`, in the real Books' shapes (`features/books/shapes.json`, #272):
// each a Cover and its Preview, all Spreads; `steps` counts a Book's steps from its Preview length.
// placeholder-one: ru, portrait, its Cover a little larger than its Pages; placeholder-two: be, portrait, no Belarusian
// Translated title; placeholder-three: ru, landscape Pages, a Paper tint. Each has a description in every Site language
// and a Translated title in en and pl.
const one = '/en/books/placeholder-one';
const two = '/en/books/placeholder-two';
const three = '/en/books/placeholder-three';
// Turns are instant (reduced motion) unless a test is about the animation: CI renders WebGL in software, where an
// animated Turn can outlast an assertion's timeout.
test.use({ reducedMotion: 'reduce' });

const sizes = {
  phone: { width: 390, height: 844 },
  landscape: { width: 844, height: 390 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1280, height: 800 },
};

const next = (page: Page) => page.getByRole('button', { name: en.Book.next });
const prev = (page: Page) => page.getByRole('button', { name: en.Book.prev });
const open = async (page: Page, path: string, viewport = sizes.desktop) => {
  await page.setViewportSize(viewport);
  await visit(page, path);
};

/** The open Book info: a box in the middle of the viewport, clear of its edges, over a veil. */
const expectCentredOverVeil = async (page: Page, viewport: { width: number; height: number }) => {
  const box = (await page.getByRole('dialog').boundingBox())!;
  expect(box.width).toBeLessThan(viewport.width);
  expect(box.height).toBeLessThan(viewport.height);
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThanOrEqual(1);
  // the Book screen shows faded through a veil over the whole viewport
  expect(await page.locator('[data-slot=dialog-overlay]').boundingBox()).toEqual({ x: 0, y: 0, ...viewport });
};

const drag = async (page: Page, from: number, to: number) => {
  const box = await pageBox(page);
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * from, y);
  await page.mouse.down();
  // each step waits for a frame, ~1 s in CI's software WebGL; the release snaps the pose to the pointer anyway (#276)
  await page.mouse.move(box.x + box.width * to, y, { steps: 3 });
  // hold still before letting go, so the release is not a flick
  await page.waitForTimeout(300);
  await page.mouse.move(box.x + box.width * to, y);
  await page.mouse.up();
};

test('the top bar, the Title rows and the Book; nothing scrolls, every control is at least 44×44', async ({ page }) => {
  await open(page, three);
  await expect(page).toHaveTitle('Ещё одна заглушка');
  await expect(page.getByRole('link', { name: en.Book.back })).toHaveAttribute('href', '/en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ещё одна заглушка');
  await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('lang', 'ru');
  await expect(page.getByText('Placeholder Book 3')).toBeVisible();
  await expect(page.getByText('In Russian')).toBeVisible();
  for (const control of await page.locator('header :is(a, button):visible, .book-turns button').all()) {
    const box = (await control.boundingBox())!;
    expect(Math.min(box.width, box.height), (await control.getAttribute('aria-label')) ?? '').toBeGreaterThanOrEqual(
      44,
    );
  }
  for (const viewport of Object.values(sizes)) {
    await page.setViewportSize(viewport);
    const [w, h] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.scrollHeight,
    ]);
    expect([w, h]).toEqual([viewport.width, viewport.height]);
  }
});

// #437: a phone, upright and on its side, and a 1280×800 laptop zoomed to 175, 200, 250 and 400%
for (const [width, height, rows] of [
  [390, 844, 2],
  [320, 568, 2],
  [844, 390, 1],
  [731, 457, 1],
  [640, 400, 1],
  [512, 320, 2],
] as const) {
  test(`${width}×${height}: every control shows, is at least 44×44 and overlaps neither another nor the Book`, async ({
    page,
  }) => {
    for (const path of [one, three]) {
      await open(page, path, { width, height });
      await next(page).click();
      await expect(counter(page)).toContainText('2 /');
      const controls = page.locator('.book-screen :is(a, button):visible:not(.end-card *)');
      const boxes = [{ name: 'the Book', ...(await pageBox(page)) }];
      for (const control of await controls.all()) {
        const name = (await control.getAttribute('aria-label')) ?? (await control.innerText());
        await expect(control, name).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(Math.min(box.width, box.height), name).toBeGreaterThanOrEqual(44);
        boxes.push({ name, ...box });
      }
      expect(boxes).toHaveLength(1 + 5 + 3); // back, ⓘ, the language menu, ‹ and ›; the dots
      await expect(counter(page)).toBeInViewport({ ratio: 1 });
      for (const [i, a] of boxes.entries())
        for (const b of boxes.slice(i + 1))
          expect(
            a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y,
            `${a.name} and ${b.name}`,
          ).toBe(true);
      // the Title rows are for screen readers; the Book has all the rest of the height
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      expect((await page.locator('.book-view').boundingBox())!.height).toBe(height - 44 * rows);
    }
  });
}

// a phone has no such controls (phone-book.e2e.ts)
test.describe('tablet, by touch', () => {
  test.use({ hasTouch: true });

  test('a tap Turns either way and changes the Book either way (#437)', async ({ page }) => {
    await open(page, one, sizes.tablet);
    await openCover(page);
    await expect(counter(page)).toContainText('2 /');
    await next(page).tap();
    await expect(counter(page)).toContainText('3 /');
    await prev(page).tap();
    await expect(counter(page)).toContainText('2 /');
    const dots = page.locator('.book-dots button');
    await dots.nth(1).tap();
    await expect(page).toHaveURL(two);
    await dots.nth(0).tap();
    await expect(page).toHaveURL(one);
  });
});

test('one Page in a small window, a Spread on wide screens', async ({ page }) => {
  await open(page, two, sizes.phone);
  await expect(counter(page)).toHaveText(`${stepAt(1, two, 'page')}Page 1 of ${steps(two, 'page')}`);
  await open(page, two);
  await expect(counter(page)).toHaveText(`${stepAt(1, two)}Spread 1 of ${steps(two)}`);
});

test('the Turn buttons count Pages, the End card and the Back cover, announce them and stop at the Back cover', async ({
  page,
}) => {
  await open(page, one);
  await expect(prev(page)).toBeDisabled();
  await expect(counter(page)).toHaveAttribute('aria-live', 'polite');
  await openCover(page);
  const [end, last] = [endStep(one), steps(one)];
  await expect(counter(page)).toHaveText(`${stepAt(2, one)}Spread 2 of ${last}`);
  // every Preview Spread, then the End card
  for (let n = 3; n < end; n++) {
    await next(page).click();
    await expect(counter(page)).toHaveText(`${stepAt(n, one)}Spread ${n} of ${last}`);
  }
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'true');
  await next(page).click();
  // screen readers hear the End card's title instead of its number
  await expect(counter(page)).toHaveText(`${stepAt(end, one)}${en.Book.endTitle}`);
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
  await expect(page.locator('.end-card')).toContainText(en.Book.endBody);
  // the Back cover is the last step (#425)
  await next(page).click();
  await expect(counter(page)).toHaveText(`${stepAt(last, one)}${en.Book.backCover}`);
  await expect(prev(page)).toBeEnabled();
  await expect(next(page)).toBeDisabled();
  await expect(next(page)).toBeFocused(); // still focusable, so keyboard users are not dropped out of the controls
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'true');
  await openBackCover(page);
  await expect(counter(page)).toHaveText(`${stepAt(end, one)}${en.Book.endTitle}`);
  await prev(page).click();
  await expect(counter(page)).toContainText(stepAt(end - 1, one));
});

// #458: the End card's contact row: a link that writes an e-mail, and an icon that copies the address, as a `mailto:` link
// does nothing in a browser with no mail app (#407)
/** The live End card's contact row: its two controls, the address and what a screen reader hears of a copy. */
const contactOf = (page: Page) => {
  const card = page.locator('.book-view .end-card');
  return {
    mail: card.getByRole('link', { name: `${en.Book.contact} ${E2E_CONTACT}`, exact: true }),
    address: card.getByText(E2E_CONTACT, { exact: true }),
    copy: card.getByRole('button', { name: en.Book.copy, exact: true }),
    status: card.getByRole('status'),
  };
};
const toEndCard = async (page: Page, path: string, viewport = sizes.desktop, view?: 'page') => {
  await open(page, path, viewport);
  const turns = endStep(path, view) - 1;
  for (let i = 1; i <= turns; i++) await turn(page, i, turns);
};
const selected = (page: Page) => page.evaluate(() => getSelection()!.toString());

test('the End card offers an e-mail naming the Book; its link and its copy icon are each ≥ 44×44, reachable by keyboard with a focus ring of their own', async ({
  page,
}) => {
  await open(page, one);
  const { mail, copy } = contactOf(page);
  await expect(mail).toHaveCount(0); // hidden under the Pages until the end
  await openCover(page);
  for (let n = 3; n <= endStep(one); n++) await next(page).click();
  const subject = encodeURIComponent(en.Book.contactSubject.replace('{title}', 'Книга-заглушка'));
  await expect(mail).toHaveAttribute('href', `mailto:${E2E_CONTACT}?subject=${subject}`);
  await page.keyboard.press('Shift+Tab'); // from › to ‹
  for (const part of [copy, mail]) {
    const box = (await part.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await expect(part).toHaveCSS('outline-style', 'none');
    await page.keyboard.press('Shift+Tab');
    await expect(part).toBeFocused();
    await expect(part).toHaveCSS('outline-style', 'solid');
  }
  // a click reaches the link through the viewer's drag handling (mailto: itself would leave the browser)
  await mail.evaluate((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      a.dataset.clicked = '';
    }),
  );
  await mail.click();
  await expect(mail).toHaveAttribute('data-clicked');
});

test('the copy icon copies the address and says so, by keyboard too (#407)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await toEndCard(page, one);
  const { address, copy, status } = contactOf(page);
  await expect(address).toBeVisible();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await expect(status).toBeEmpty();
  // both are watched from before the press: "Address copied" shows for 2 s
  const says = Promise.all([
    expect(status).toHaveText(en.Book.copied),
    expect(page.locator('.book-view .end-line').getByText(en.Book.copied)).toBeVisible(),
  ]);
  await copy.click();
  await says;
  expect(await clipboard()).toBe(E2E_CONTACT);
  await expect(address).toBeVisible(); // "Address copied" goes by itself
  await expect(status).toBeEmpty();

  await page.evaluate(() => navigator.clipboard.writeText('-'));
  await next(page).focus();
  await page.keyboard.press('Shift+Tab'); // to ‹
  await page.keyboard.press('Shift+Tab');
  await expect(copy).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(status).toHaveText(en.Book.copied);
  expect(await clipboard()).toBe(E2E_CONTACT);
});

test('a refused clipboard: nothing says "Address copied", and the address is selected, to be copied by hand (#407)', async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => {
      document.documentElement.dataset.refused = '';
      return Promise.reject(new DOMException('', 'NotAllowedError'));
    };
  });
  await toEndCard(page, one);
  const { address, copy, status } = contactOf(page);
  await copy.click();
  await expect(page.locator('html')).toHaveAttribute('data-refused');
  await expect.poll(() => selected(page)).toBe(E2E_CONTACT);
  await expect(status).toBeEmpty();
  await expect(address).toBeVisible();
});

for (const [name, viewport, view] of [
  ['a desktop', sizes.desktop, undefined],
  ['a phone', sizes.phone, 'page'],
] as const)
  test(`a press on the End card's link or copy icon, or a drag from it, neither Turns nor Switches: ${name} (#407, #424)`, async ({
    page,
  }) => {
    await toEndCard(page, two, viewport, view);
    const last = endStep(two, view);
    const title = await page.getByRole('heading', { level: 1 }).textContent();
    const { mail, copy } = contactOf(page);
    await mail.evaluate((a) => a.addEventListener('click', (e) => e.preventDefault())); // mailto: would leave the browser
    const p = await pageBox(page);
    for (const part of [mail, copy]) {
      const box = (await part.boundingBox())!;
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      // across the card, which would Turn back, and up it, which would Switch
      for (const to of [
        { x: p.x + p.width - 4, y },
        { x, y: p.y + 4 },
      ]) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 3 });
        await page.mouse.up();
        await frames(page);
        await expect(counter(page)).toContainText(stepAt(last, two, view));
      }
      await part.click();
      await frames(page);
      await expect(counter(page)).toContainText(stepAt(last, two, view));
    }
    // the next Turn back is one step from the End card, on the same Book: none of the above was still on its way
    await copy.blur();
    await page.keyboard.press('ArrowLeft');
    await expect(counter(page)).toContainText(stepAt(last - 1, two, view));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title!);
    await expect(page.locator('.cube')).toBeHidden();
  });

test('without a contact address the End card has no contact row (#407)', async ({ page }) => {
  // the address is baked into the static build, so the page is served as a build without one makes it
  let taken = 0;
  await page.route(`**${one}`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/\\"contact\\":\{.*?\}/g, () => {
      taken++;
      return '\\"contact\\":\\"$undefined\\"';
    });
    await route.fulfill({ response, body });
  });
  await toEndCard(page, one);
  expect(taken).toBeGreaterThan(0);
  const card = page.locator('.book-view .end-card');
  await expect(card).toContainText(en.Book.endBody);
  await expect(card.locator('a, button, .end-contact, [role=status]')).toHaveCount(0);
  await expect(page.getByText(E2E_CONTACT)).toHaveCount(0);
});

for (const [name, path, viewport, view] of [
  ['a portrait Book on a phone', one, sizes.phone, 'page'],
  ['a landscape Book on a phone', three, sizes.phone, 'page'],
  ['a portrait Book on a phone on its side', one, sizes.landscape, 'page'],
  ['a landscape Book on a phone on its side', three, sizes.landscape, 'page'],
  ['a portrait Book on a desktop', one, sizes.desktop, 'spread'],
  ['a landscape Book on a desktop', three, sizes.desktop, 'spread'],
] as const)
  test(`the End card's white card fits its Pastedown in every Site language, its text and icon stand off it, and the still image under it is the same picture: ${name} (#392, #458)`, async ({
    page,
  }) => {
    test.slow(); // CI's software WebGL
    await open(page, path, viewport);
    const turns = endStep(path, view) - 1;
    await turn(page, 1, turns);
    await expect(page.locator('.end-card')).toHaveCSS('font-family', /PT Sans/); // in before the End card shows
    for (let i = 2; i <= turns; i++) await turn(page, i, turns);
    for (const drawing of ['.end-card', '.end-still']) {
      await expect(page.locator(`${drawing} .end-pastedown`).first()).toBeAttached();
      await expect(page.locator(`${drawing}:not(:has(.end-pastedown))`)).toHaveCount(0); // one for each closed side
    }
    await landed(page);
    await liesStill(page);
    const p = await pageBox(page);
    // Linux smooths the letters of a layer that Turns in grey and those of the still image in colour (the letters alone
    // are 2.8 % of a desktop's px), so in CI's software drawing the two are compared without them
    const noText = E2E_GPU
      ? undefined
      : await page.addStyleTag({ content: ':is(.end-card, .end-still) * { color: transparent !important }' });
    const live = await pixels(page, p);
    const hide = await page.addStyleTag({ content: '.book-view, .book-view * { visibility: hidden !important }' });
    const still = (await pixels(page, p)).flat();
    const off = live.flat().map((c, i) => Math.max(...c.map((v, ch) => Math.abs(v - still[i]![ch]!))));
    // CI's software drawing: a wrong shade is off over an area. A few px at the white card's round corners and along the Board
    // (up to 0.12 % of them) are smoothed another way, as the live card is a layer that Turns (#425). The Mac's GPU
    // differs by up to 0.09 everywhere.
    if (E2E_GPU) expect(off.reduce((m, d) => Math.max(m, d), 0)).toBeLessThanOrEqual(0.18);
    else {
      const wide = live[0]!.length;
      const at = off.flatMap((d, i) => (d > 0.02 ? [[i % wide, Math.floor(i / wide)] as const] : []));
      const [xs, ys] = [at.map(([x]) => x), at.map(([, y]) => y)];
      const where = `px off, x ${Math.min(...xs)}–${Math.max(...xs)}, y ${Math.min(...ys)}–${Math.max(...ys)}`;
      expect(at.length / off.length, where).toBeLessThan(0.003);
    }
    await noText?.evaluate((style) => (style as Element).remove());
    await hide.evaluate((style) => (style as Element).remove());
    // the icon's own colour fades back in
    const fades = () => document.getAnimations().filter((f) => f instanceof CSSTransition).length;
    await expect.poll(() => page.evaluate(fades)).toBe(0);

    // what is really behind the text and the icon, as drawn, with both gone: the plain white card, nothing else
    const card = page.locator('.end-card');
    const read = ['h2', 'h2 + p', 'h2 + p + p', '.end-invite', '.end-email'];
    const colourOf = (selector: string) => card.locator(selector).evaluate((e) => getComputedStyle(e).color);
    const inks = Object.fromEntries(
      await Promise.all([...read, '.end-copy'].map(async (s) => [s, await colourOf(s)] as const)),
    );
    const css = (rgb: string) =>
      hex(
        rgb
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number),
      );
    const drawn = (linear: number[]) =>
      hex(linear.map((v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
    const bare = await page.addStyleTag({
      content: '.end-card .end-text > * { opacity: 0 !important; transition: none !important }',
    });
    for (const [selector, ink] of Object.entries(inks)) {
      const behind = new Set((await pixels(page, (await card.locator(selector).boundingBox())!)).flat().map(drawn));
      expect([...behind], selector).toEqual(['#ffffff']);
      expect(contrast('#ffffff', css(ink)), selector).toBeGreaterThanOrEqual(selector === '.end-copy' ? 3 : 4.5);
    }
    await bare.evaluate((style) => (style as Element).remove());

    // it fits in every Site language, with an Owner note as long as the real ones (#407), and on a phone also with the
    // browser's text at 200%; measured after the pictures, as changing the live card's texts redraws it
    for (const text of view === 'page' ? ['100%', '200%'] : ['100%'])
      for (const [language, { Book: book }] of Object.entries({ ru, be, pl, en })) {
        const fit = await page.locator('.end-card').evaluate(
          (card, { book, text }) => {
            document.documentElement.style.fontSize = text;
            const q = (s: string) => card.querySelector<HTMLElement>(s)!;
            const texts = [
              [q('h2'), book.endTitle],
              [q('h2 + p'), book.endBody],
              [
                q('h2 + p + p'),
                'Это примечание-заглушка: оно не короче самого длинного примечания, написанного для сайта сейчас.',
              ],
              [q('.end-invite'), book.contact],
              [q('.end-line > :last-child'), book.copied],
            ] as const;
            const was = texts.map(([e]) => e.textContent);
            texts.forEach(([e, text]) => (e.textContent = text));
            const box = (e: Element) => e.getBoundingClientRect();
            /** How far `e`'s own text and box go past `of`'s, in px. */
            const past = (e: Element, of: Element) => {
              const range = document.createRange();
              range.selectNodeContents(e);
              const o = box(of);
              return Math.max(
                ...[box(e), ...range.getClientRects()].map((r) =>
                  Math.max(o.left - r.left, r.right - o.right, o.top - r.top, r.bottom - o.bottom),
                ),
              );
            };
            const white = q('.end-text');
            const over = Math.max(
              past(white, card),
              ...[...white.children].map((e) => (e.getAttribute('role') === 'status' ? 0 : past(e, white))),
              ...[...card.querySelectorAll('.end-invite, .end-line, .end-line > *')].map((e) =>
                past(e, q('.end-write')),
              ),
            );
            // the link's two lines stay together, however large the text
            const apart = box(q('.end-line')).top - box(q('.end-invite')).bottom;
            const targets = [...card.querySelectorAll('a, button')].map((e) => Math.min(box(e).width, box(e).height));
            const line = parseFloat(getComputedStyle(q('h2 + p')).fontSize);
            const icon = box(q('.end-copy'));
            const stretched = icon.height - icon.width;
            texts.forEach(([e], i) => (e.textContent = was[i]!));
            document.documentElement.style.fontSize = '';
            return { over, apart, target: Math.min(...targets), line, stretched };
          },
          { book, text },
        );
        expect(fit.over, `${language}, text ${text}`).toBeLessThanOrEqual(0.5);
        expect(fit.apart, `${language}, text ${text}`).toBeLessThanOrEqual(12);
        expect(fit.target, `${language}, text ${text}`).toBeGreaterThanOrEqual(44);
        expect(fit.stretched, `${language}, text ${text}`).toBeLessThanOrEqual(0.5); // the icon's button stays as wide as tall
        expect(fit.line, `${language}, text ${text}`).toBeGreaterThanOrEqual(13.5);
      }
  });

/** How far the colours along a box's spine, its first 6 %, are off the colour in its middle, over a few rows. */
const shadeAtSpine = async (page: Page, { x, y, width, height }: Outline) => {
  const rows = await Promise.all(
    [0.06, 0.94].map((at) => pixels(page, { x: x + 2, y: y + height * at, width: width / 2, height: 2 })),
  );
  return Math.max(
    ...rows.flat().flatMap((row) => {
      const middle = row.at(-1)!;
      return row.slice(0, Math.ceil(row.length * 0.12)).flatMap((c) => c.map((v, ch) => Math.abs(v - middle[ch]!)));
    }),
  );
};

test('the last Spread has no shade along its spine, as no other has: the live End card, its still image and its face on the cube (#458)', async ({
  page,
}) => {
  test.slow(); // CI's software WebGL
  await plainPictures(page); // the Pastedown in one colour, so any shade is the site's
  await toEndCard(page, two);
  for (const drawing of ['.end-card', '.end-still'])
    await expect(page.locator(`${drawing} .end-pastedown`).first()).toBeAttached();
  await liesStill(page);
  const p = await pageBox(page);
  expect(await shadeAtSpine(page, p), 'the live card').toBeLessThanOrEqual(0.01);
  const hide = await page.addStyleTag({ content: '.book-view, .book-view * { visibility: hidden !important }' });
  expect(await shadeAtSpine(page, p), 'the still image').toBeLessThanOrEqual(0.01);
  await hide.evaluate((style) => (style as Element).remove());

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const move = await pressAt(page, 0.25, 0.8);
  await move(0.25, 0.7);
  const face = page.locator('.cube [data-face=from] .end-page');
  await expect(face).toBeVisible();
  await frames(page);
  const right = (await face.boundingBox())!;
  expect(await shadeAtSpine(page, right), "the cube's face").toBeLessThanOrEqual(0.01);
  // its Board has the live one's two colours (#468), read below the Pages, where the tilted face still lies level
  const { tone, backTone = tone } = stored(two);
  const board = (await page.locator('.cube [data-face=from] .face-board').boundingBox())!;
  const below = right.y + right.height;
  const y = (below + board.y + board.height) / 2 - 1;
  for (const [at, colour] of [
    [0.15, tone],
    [0.65, backTone],
  ] as const) {
    const strip = { x: board.x + board.width * at, y, width: board.width * 0.2, height: 2 };
    expect(near(await mean(page, strip), colour, 0.02), `the cube's Board at ${at}`).toBe(true);
  }
  await page.mouse.up();
});

// #439: a 1280×800 laptop zoomed to 400%; at the Page's own size the text would be ~4 px
for (const path of [one, two, three])
  test(`320×200, ${path}: the End card's text is readable and scrolls to its contact row, in every Site language, and scrolling neither Turns nor Switches`, async ({
    page,
  }) => {
    await toEndCard(page, path, { width: 320, height: 200 }, 'page');
    const card = page.locator('.book-view .end-card .end-text');
    const { mail, copy } = contactOf(page);
    for (const [language, { Book: book }] of Object.entries({ ru, be, pl, en })) {
      const seen = await card.evaluate((el, book) => {
        const q = (s: string) => el.querySelector<HTMLElement>(s)!;
        const texts = [
          [q('h2'), book.endTitle],
          [q('h2 + p'), book.endBody],
          [q('.end-invite'), book.contact],
          [q('.end-line > :last-child'), book.copied],
        ] as const;
        const was = texts.map(([e]) => e.textContent);
        texts.forEach(([e, text]) => (e.textContent = text));
        const pieces = [...el.querySelectorAll('h2, p, .end-invite, .end-line > *, .end-copy')];
        const sizes = pieces.map((e) => parseFloat(getComputedStyle(e).fontSize));
        const top = el.getBoundingClientRect().top - el.scrollTop;
        // the least room under a word or control at the end of the scroll
        const under = Math.min(...pieces.map((e) => el.scrollHeight - (e.getBoundingClientRect().bottom - top)));
        const sideways = el.scrollWidth - el.clientWidth;
        texts.forEach(([e], i) => (e.textContent = was[i]!));
        return { smallest: Math.min(...sizes), sideways, under };
      }, book);
      expect(seen.under, language).toBeGreaterThanOrEqual(0);
      expect(seen.smallest, language).toBeGreaterThanOrEqual(14);
      expect(seen.sideways, language).toBe(0);
    }
    const last = stepAt(endStep(path, 'page'), path, 'page');
    await expect(counter(page)).toContainText(last);
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + 40, box.y + 20);
    await page.mouse.wheel(0, 2000);
    await expect(copy).toBeInViewport({ ratio: 1 });
    await expect(mail).toBeInViewport({ ratio: 1 });
    await page.mouse.wheel(0, 300); // at its end too
    await frames(page);
    await expect(page.locator('.cube')).toBeHidden();
    await expect(counter(page)).toContainText(last);
    await expect(page).toHaveURL(path);
  });

test('an End card reached before its font keeps the site’s own; the font comes once the reader has turned back (#392)', async ({
  page,
}) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/*.woff2', async (route) => {
    await held;
    await route.continue();
  });
  await open(page, one);
  const turns = endStep(one) - 1;
  for (let i = 1; i <= turns; i++) await turn(page, i, turns);
  release();
  const loaded = () => page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length);
  await expect.poll(loaded).toBe(6); // Latin, Polish and Cyrillic letters, regular and bold
  await expect(page.locator('.end-card')).not.toHaveCSS('font-family', /PT Sans/);
  await prev(page).click();
  await expect(page.locator('.end-card')).toHaveCSS('font-family', /PT Sans/);
});

for (const [name, path, slug, viewport, size] of [
  ['in a Spread, as the right Page', two, 'placeholder-two', sizes.desktop, 'spread'],
  ['on a phone, as the one Page', one, 'placeholder-one', sizes.phone, 'page'],
] as const) {
  test(`the Board shows round every Page and the End card, left of the spine in the Cover's colour and right of it in the Back cover's (#468), none at the spine, ${name}`, async ({
    page,
  }) => {
    await open(page, path, viewport);
    const { tone, backTone = tone } = stored(slug);
    const turns = endStep(slug, size) - 1; // to the End card
    for (let i = 0; i < turns; i++) {
      await turn(page, i + 1, turns);
      const p = await pageBox(page);
      const b = Math.floor(BOARD * p.width); // docs/plan.md "Book frame"
      const left = path === two ? p.x - p.width : p.x; // a Spread's left Page
      // the Board's own colour shows between its raised edge and the Pages' shadow (#422), a line 2 px wide on a phone
      const flat = 2;
      const out = b - EDGE.width - flat; // from the Pages
      const strips = [
        { x: p.x + p.width + out, y: p.y + p.height * 0.25, width: flat, height: p.height * 0.5, board: backTone }, // outer side
        { x: p.x + p.width * 0.25, y: p.y - out - flat, width: p.width * 0.5, height: flat, board: backTone }, // top
        { x: p.x + p.width * 0.25, y: p.y + p.height + out, width: p.width * 0.5, height: flat, board: backTone }, // bottom
        ...(path === two
          ? [
              { x: left - out - flat, y: p.y + p.height * 0.25, width: flat, height: p.height * 0.5, board: tone },
              { x: left + p.width * 0.25, y: p.y - out - flat, width: p.width * 0.5, height: flat, board: tone },
            ]
          : []),
      ];
      for (const { board, ...strip } of strips)
        expect(near(await mean(page, strip), board), `Turn ${i + 1}, ${JSON.stringify(strip)}`).toBe(true);
      // both Covers have a band along their spine, 14% of their width: the Board takes its colour by the spine, top and
      // bottom, either side of it in a Spread (#208); read past the Joint, where only the linen's threads are on it (#423)
      {
        const spineColour = stored(slug).spine!.colour;
        for (const x of [p.x + p.width * 0.085, ...(path === two ? [p.x - p.width * 0.13] : [])])
          for (const y of [p.y - out - flat, p.y + p.height + out])
            expect(
              near(await mean(page, { x, y, width: p.width * 0.045, height: flat }), spineColour, 0.06),
              `Turn ${i + 1}, spine band at ${x}, ${y}`,
            ).toBe(true);
      }
      // one Page's spine is its left edge: the background shows there, not the Board
      // (on a phone the Page fills the screen's width: only the side gutter is left of it)
      const spine = Math.max(0, p.x - b * 0.75);
      if (path === one)
        expect(
          near(
            await mean(page, {
              x: spine,
              y: p.y + p.height * 0.25,
              width: Math.min(b * 0.5, p.x - spine),
              height: p.height * 0.5,
            }),
            backTone,
          ),
        ).toBe(false);
    }
  });
}

/**
 * How much the still image and the live Book may differ at a handover, linear light. Twice the larger measurement
 * (ADR-0009): 0.0152 on the Mac's GPU, 0.0197 in CI's software drawing, both at a round corner.
 */
const HANDOVER = 0.04;

/**
 * A Board's sides from its outline in, a colour (linear) per device px, each the mean along the side's middle half, so its
 * grain is out of it; and its two outer corners' 6 × 6 px. `spread`: its left side is an outer one too.
 */
const boardSides = async (page: Page, o: Outline, spread = false) => {
  const IN = 9; // CSS px: the edge and the flat Board, on a phone's Board (11 px) most of the Pages' shadow
  const along = (v: number, size: number) => [v + size * 0.25, size * 0.5] as const;
  const [x, width] = spread ? ([o.x + o.width * 0.6, o.width * 0.3] as const) : along(o.x, o.width); // clear of the spine band
  const [y, height] = along(o.y, o.height);
  const [right, bottom] = [o.x + o.width, o.y + o.height];
  // a phone's closed Cover runs off the screen on both sides (#426)
  const [seenLeft, seen] = [o.x >= 0, right <= page.viewportSize()!.width];
  const lines = async (box: Outline, across: 'x' | 'y', flip = false) => {
    const px = await pixels(page, box);
    const rows = across === 'y' ? px : px[0]!.map((_, i) => px.map((row) => row[i]!));
    const means = rows.map((row) => [0, 1, 2].map((ch) => row.reduce((sum, c) => sum + c[ch]!, 0) / row.length));
    return flip ? means.reverse() : means;
  };
  const corner = async (y: number) => {
    const all = (await pixels(page, { x: right - 6, y, width: 6, height: 6 })).flat();
    return [0, 1, 2].map((ch) => all.reduce((sum, c) => sum + c[ch]!, 0) / all.length);
  };
  return {
    top: await lines({ x, y: o.y, width, height: IN }, 'y'),
    bottom: await lines({ x, y: bottom - IN, width, height: IN }, 'y', true),
    left: seenLeft ? await lines({ x: o.x, y, width: IN, height }, 'x') : [],
    right: seen ? await lines({ x: right - IN, y, width: IN, height }, 'x', true) : [],
    corners: seen ? [await corner(o.y), await corner(bottom - 6)] : [],
  };
};
type Sides = Awaited<ReturnType<typeof boardSides>>;

/** The top and left sides are lit and the bottom and right ones shaded, against the flat Board inside the edge (#422). */
const expectLit = (sides: Sides, at: string, leftToo: boolean) => {
  const light = (lines: number[][], from: number, to: number) => {
    const dpr = lines.length / 9;
    const part = lines.slice(Math.round(from * dpr), Math.round(to * dpr)).flat();
    return part.reduce((sum, v) => sum + v, 0) / part.length;
  };
  const against = (lines: number[][]) => light(lines, 1, 3) - light(lines, 5, 7);
  expect(against(sides.top), `${at}: the top edge is lit`).toBeGreaterThan(0.005);
  expect(against(sides.bottom), `${at}: the bottom edge is shaded`).toBeLessThan(-0.005);
  if (sides.right.length) expect(against(sides.right), `${at}: the right edge is shaded`).toBeLessThan(-0.005);
  if (leftToo) expect(against(sides.left), `${at}: the left edge is lit`).toBeGreaterThan(0.005);
};

const srgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
/**
 * How far a Cover's spine is from its own shading (globals.css) on a plain colour, about 2 px in, linear light: a raised
 * edge there, if one is drawn by mistake, is at its lightest (#422).
 */
const offSpine = (left: number[][], plain: readonly number[]) => {
  const dpr = left.length / 9;
  const lin = (v: number) => ((v + 0.055) / 1.055) ** 2.4;
  return Math.max(
    ...[1.5, 2].flatMap((css) => {
      const t = (css + 0.5 / dpr) / 6 / 0.55; // from the dark at the spine to the light ridge
      const [white, opacity] = [0.18 * t, 0.22 + (0.18 - 0.22) * t];
      return plain.map((v, ch) => Math.abs(left[css * dpr]![ch]! - lin((v / 255) * (1 - opacity) + white)));
    }),
  );
};
/** How black the Pages' shadow is on the Board just right of the Page `p`, 0.5 to 1 px out, against the flat Board. */
const shadowBeside = async (page: Page, p: Outline, board: number) => {
  const px = await pixels(page, { x: p.x + p.width, y: p.y + p.height / 4, width: board, height: p.height / 2 });
  const dpr = px[0]!.length / Math.round(board);
  const light = (css: number, size: number) => {
    const part = px.flatMap((row) => row.slice(Math.round(css * dpr), Math.round((css + size) * dpr))).flat();
    return srgb(part.reduce((sum, v) => sum + v, 0) / part.length);
  };
  return 1 - light(0.5, 0.5) / light(board - 6, 1);
};

/** How far two drawings of one Board are apart: the largest difference of a line of its sides, or of a corner, and where. */
const apart = (a: Sides, b: Sides) =>
  (Object.keys(a) as (keyof Sides)[])
    .flatMap((side) =>
      a[side].map((c, i) => ({
        off: Math.max(...c.map((v, ch) => Math.abs(v - b[side][i]![ch]!))),
        at: `${side} ${i}`,
      })),
    )
    .reduce((most, one) => (one.off > most.off ? one : most));

/** A Cover on the Shelf, scrolled to, once the Covers are up; its box on whole px across, as Chrome draws it. */
const shelvedCover = async (page: Page, slug: string): Promise<Outline> => {
  await page.goto('/en');
  await expect(page.locator('.shelf[data-rise]')).toHaveCount(0);
  const picture = page.locator(`.shelf li:has(a[href$="${slug}"]) picture`);
  await picture.scrollIntoViewIfNeeded();
  const cover = (await picture.boundingBox())!;
  const x = Math.round(cover.x);
  return { ...cover, x, width: Math.round(cover.x + cover.width) - x };
};
/** What `read` finds on the Book as the curl draws it, then as its still image does. */
const liveAndStill = async <T>(page: Page, read: () => Promise<T>) => {
  const live = await read();
  const hide = await page.addStyleTag({ content: '.book-view, .book-view * { visibility: hidden !important }' });
  await frames(page);
  const still = await read();
  await hide.evaluate((style: HTMLElement) => style.remove());
  await frames(page);
  return [live, still] as const;
};

// #422, on plain Covers and Pages. A phone's closed Book has its sides off the screen (#426): on its side it shows whole
for (const [size, path, slug] of [
  ['phone', one, 'placeholder-one'],
  ['landscape', one, 'placeholder-one'],
  ['desktop', two, 'placeholder-two'],
] as const) {
  test(`the Board's raised edge is lit from the top left on the Shelf, the closed Book and the open one, and the still image matches the live Book, ${size} (#422)`, async ({
    browser,
  }) => {
    test.slow(); // three positions, each read from many screenshots
    const note = (type: string, description: string) => test.info().annotations.push({ type, description });
    const context = await browser.newContext({
      viewport: sizes[size],
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await plainPictures(page);
    const shelved = await boardSides(page, await shelvedCover(page, slug));
    expectLit(shelved, 'on the Shelf', false);
    /** The spine has its own shading and no raised edge over it. */
    const expectPlainSpine = (sides: Sides, at: string) => {
      const off = offSpine(sides.left, PLAIN);
      note('spine', `${at}: ${off.toFixed(4)}`);
      expect(off, `${at}: the spine`).toBeLessThan(0.03); // the linen's threads (#423): twice the most measured, 0.015
    };
    expectPlainSpine(shelved, 'on the Shelf');

    await open(page, path, sizes[size]);
    const spread = size === 'desktop';
    const p = await pageBox(page);
    const b = Math.floor(BOARD * p.width);
    const opened: Outline = {
      x: spread ? p.x - p.width - b : p.x,
      y: p.y - b,
      width: (spread ? 2 * p.width + b : p.width) + b,
      height: p.height + 2 * b,
    };
    const closed = await closedBook(page);
    const both = <T>(read: () => Promise<T>) => liveAndStill(page, read);
    const check = async (at: string, outline: Outline, open: boolean) => {
      const [live, still] = await both(() => boardSides(page, outline, open && spread));
      expectLit(live, at, open && spread);
      expectLit(still, `${at}, still`, open && spread);
      const off = apart(live, still);
      note('apart', `${at}: ${off.off.toFixed(4)} (${off.at})`);
      expect(off.off, `${at}: the still image against the live Book, ${off.at}`).toBeLessThan(HANDOVER);
      return [live, still] as const;
    };

    // on its side a phone's row of controls lies over the Book's lower edge (#426)
    const row = await page.addStyleTag({ content: '.book-turns, .book-dots { visibility: hidden !important }' });
    const shut = await check('closed', closed, false);
    await row.evaluate((style) => (style as Element).remove());
    if (size === 'phone') expect(closed.x, 'the spine is off the screen').toBeLessThan(-9);
    else for (const sides of shut) expectPlainSpine(sides, 'closed');
    if (size === 'landscape') return context.close(); // open, its Board is thinner than what is read here
    if (spread) {
      // beside a closed Book is the page's background, right up to the spine
      const empty = { ...closed, x: closed.x - 40, width: 40 };
      for (const drawn of await both(() => pixels(page, empty))) {
        const other = drawn.flat().filter((c) => c.some((v, ch) => Math.abs(v - drawn[0]![0]![ch]!) > 0.004));
        expect(other, 'left of the closed Book').toHaveLength(0);
      }
    }
    const turns = endStep(slug, spread ? 'spread' : 'page') - 1;
    for (let i = 1; i <= turns; i++) {
      await turn(page, i, turns);
      if (i > 1) continue;
      await check('open', opened, true);
      for (const black of await both(() => shadowBeside(page, p, b))) {
        note('shadow', black.toFixed(3));
        expect(black, 'the Pages’ shadow beside the Page').toBeGreaterThan(PAGES_SHADOW.black / 2);
        expect(black, 'the Pages’ shadow beside the Page').toBeLessThan(PAGES_SHADOW.black);
      }
    }
    await check('End card', opened, true);
    await context.close();
  });
}

/** A drawing of what lies along the spine: `px[row][column]`, sRGB 0 to 1, the mean of the three channels. */
type Strip = { px: number[][]; dpr: number };
const strip = async (page: Page, box: Outline): Promise<Strip> => {
  const px = await pixels(page, box);
  return {
    px: px.map((row) => row.map((c) => c.reduce((sum, v) => sum + srgb(v), 0) / 3)),
    dpr: px[0]!.length / box.width,
  };
};
const average = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
/** The px of the columns between two places, CSS px from the strip's left. */
const between = ({ px, dpr }: Strip, from: number, to: number) =>
  px.map((row) => row.slice(Math.ceil(from * dpr), Math.floor(to * dpr)));
/** How uneven an area is: its px' standard deviation from their column's mean, so that no shade across it counts. */
const unevenness = (px: number[][]) => {
  const columns = px[0]!.map((_, i) => px.map((row) => row[i]!));
  return Math.sqrt(average(columns.flatMap((c) => c.map((v) => (v - average(c)) ** 2))));
};
/** How alike two drawings of one area are, px by px: 1 the same light and dark, 0 nothing in common. */
const likeness = (a: number[][], b: number[][]) => {
  const [x, y] = [a.flat(), b.flat()];
  const [mx, my] = [average(x), average(y)];
  const spread = (v: number[], m: number) => Math.sqrt(average(v.map((one) => (one - m) ** 2)));
  return average(x.map((v, i) => (v - mx) * (y[i]! - my))) / (spread(x, mx) * spread(y, my));
};

// #423, on plain Covers and Pages: placeholder-three's Cover has no spine band
for (const [size, path, slug] of [
  ['phone', one, 'placeholder-one'],
  ['landscape', one, 'placeholder-one'], // a phone on its side
  ['desktop', two, 'placeholder-two'],
  ['desktop', three, 'placeholder-three'],
] as const) {
  test(`the spine band is linen and the Joint lies beside the spine, on the Shelf, the closed Book and the open one, and the still image matches the live Book, ${size}, ${slug} (#423)`, async ({
    browser,
  }) => {
    test.slow(); // three positions, each read from screenshots
    const note = (type: string, description: string) => test.info().annotations.push({ type, description });
    const context = await browser.newContext({ viewport: sizes[size], deviceScaleFactor: 2, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await plainPictures(page);
    const band = stored(slug).spine?.width ?? 0;
    const plain = average(PLAIN.map((v) => v / 255));

    /** A Cover's spine side, down its middle. */
    const spineSide = (cover: Outline) =>
      strip(page, {
        x: cover.x,
        y: Math.round(cover.y + cover.height * 0.3),
        width: Math.round(cover.width * (Math.max(band, 0.08) + 0.1)),
        height: 128, // two of the linen's tiles
      });
    const [from, to] = [JOINT.centre - JOINT.half, JOINT.centre + JOINT.half];
    const expectLook = (s: Strip, at: string, width: number) => {
      // the Joint: its left wall dark, its right one light, and no tone past it
      const wall = (a: number, b: number) => average(between(s, a * width, b * width).flat()) - plain;
      const [dark, light] = [wall(from, JOINT.centre), wall(JOINT.centre, to)];
      note('joint', `${at}: ${dark.toFixed(3)}, ${light.toFixed(3)}`);
      expect(dark, `${at}: the Joint's left wall`).toBeLessThan(-0.05);
      expect(light, `${at}: the Joint's right wall`).toBeGreaterThan(0.01);
      // the linen: on the band only, in its colour
      const right = Math.max(band, to) * width + 2;
      const beside = between(s, right, right + 0.05 * width);
      expect(unevenness(beside), `${at}: no linen beside the band`).toBeLessThan(0.004);
      expect(Math.abs(average(beside.flat()) - plain), `${at}: no tone beside the band and the Joint`).toBeLessThan(
        0.01,
      );
      if (!band) {
        expect(unevenness(between(s, 0, width * to)), `${at}: a Cover without a band has no linen`).toBeLessThan(0.004);
        return;
      }
      const cloth = [between(s, COVER_SPINE + 1, from * width - 1), between(s, to * width + 1, band * width - 1)];
      const uneven = unevenness(cloth[1]!);
      const off = average(cloth.flatMap((px) => px.flat())) - plain;
      note('linen', `${at}: uneven ${uneven.toFixed(3)}, ${off.toFixed(3)} off the band's colour`);
      expect(uneven, `${at}: the linen shows`).toBeGreaterThan(0.02);
      expect(Math.abs(off), `${at}: the band keeps its colour on average`).toBeLessThan(0.03);
    };
    const expectAlike = (live: Strip, still: Strip, at: string) => {
      // each column's mean, both walls of the Joint and the spine's shading included
      const columns = ({ px }: Strip) => px[0]!.map((_, i) => average(px.map((row) => row[i]!)));
      const theirs = columns(still);
      const off = Math.max(...columns(live).map((v, i) => Math.abs(v - theirs[i]!)));
      const like = band ? likeness(live.px, still.px) : 1;
      note('apart', `${at}: ${off.toFixed(4)}, likeness ${like.toFixed(3)}`);
      expect(off, `${at}: the still image against the live Book`).toBeLessThan(HANDOVER);
      expect(like, `${at}: the same threads in the same places`).toBeGreaterThan(0.8);
    };

    // on its side a phone's Shelf is the same one, its Covers too small to read
    if (size !== 'landscape') {
      const shelved = await shelvedCover(page, slug);
      expectLook(await spineSide(shelved), 'on the Shelf', shelved.width);
    }

    await open(page, path, sizes[size]);
    const closed = await closedBook(page);
    if (size === 'phone')
      // upright, the closed Book's band and Joint are past the screen's edge (#426)
      expect(closed.x + Math.max(band, to) * closed.width, 'the spine band is off the screen').toBeLessThan(0);
    else {
      const [live, still] = await liveAndStill(page, () => spineSide(closed));
      expectLook(live, 'closed', closed.width);
      expectLook(still, 'closed, still', closed.width);
      expectAlike(live, still, 'closed');
    }

    // the open Book's Board over the Pages, either side of the spine: a line of it clear of the edge and the Pages' shadow
    const spread = size === 'desktop';
    await turn(page, 1, endStep(slug, spread ? 'spread' : 'page') - 1);
    const p = await pageBox(page);
    const b = Math.floor(BOARD * p.width);
    const { w, h } = stored(slug).cover;
    const coverW = coverWidth(p.height, b, w / h, p.width);
    const line = (left: number, width: number) =>
      strip(page, { x: left, y: Math.ceil(p.y - b + EDGE.width), width: Math.round(width), height: 2 });
    for (const side of spread ? [1, -1] : [1]) {
      const wide = coverW * (Math.max(band, to) + 0.05);
      const [open, openStill] = await liveAndStill(page, () => line(side > 0 ? p.x : Math.round(p.x - wide), wide));
      const at = side > 0 ? 'open, right of the spine' : 'open, left of the spine';
      for (const [s, name] of [
        [open, at],
        [openStill, `${at}, still`],
      ] as const) {
        // the light is the screen's: the Joint's left wall is the dark one on either side
        const start = side > 0 ? from * coverW : wide - to * coverW;
        const half = JOINT.half * coverW;
        const dark = average(between(s, start, start + half).flat());
        const light = average(between(s, start + half, start + 2 * half).flat());
        note('joint', `${name}: ${dark.toFixed(3)}, ${light.toFixed(3)}`);
        expect(light - dark, `${name}: the Joint`).toBeGreaterThan(0.05);
      }
      const like = likeness(open.px, openStill.px); // the Board's own grain differs
      note('apart', `${at}: likeness ${like.toFixed(3)}`);
      expect(like, `${at}: the still image against the live Book`).toBeGreaterThan(0.6);
    }
    await context.close();
  });
}

/**
 * #207, in a Spread: the Board's width left and right of the Pages (device px, along a row across the Book at
 * mid-height), and how far the columns along the spine (2 CSS px either side) are from those 5 to 8 px away, down the
 * middle half of the Pages (linear light). With plain Pages any difference there is the spine's line.
 */
const spreadEdges = async (page: Page) => {
  const p = await pageBox(page);
  const b = Math.floor(BOARD * p.width);
  const row = (
    await pixels(page, { x: p.x - p.width - 3 * b, y: p.y + p.height / 2, width: 2 * p.width + 6 * b, height: 1 })
  )[0]!;
  // from the background to the Pages, both plain: the Board between them has its edge and the Pages' shadow on it (#422)
  const same = (a: number[], b: number[]) => a.every((v, ch) => Math.abs(v - b[ch]!) < 0.02);
  const run = (from: number, step: number) => {
    const paper = row[Math.round(row.length / 2 + (from - row.length / 2) / 2)]!; // the middle of that side's Page
    let i = from;
    while (same(row[i]!, row[from]!)) i += step;
    const start = i;
    // the Pages begin where the paper goes on: one px of the Board's lit edge may have its tone too
    const pages = (at: number) => [0, 1, 2, 3, 4, 5].every((k) => same(row[at + k * step]!, paper));
    while (!pages(i)) i += step;
    return Math.abs(i - start);
  };
  const spine = await pixels(page, { x: p.x - 8, y: p.y + p.height * 0.25, width: 16, height: p.height * 0.5 });
  const dpr = spine[0]!.length / 16;
  const cols = spine[0]!.map(
    (_, x) => spine.reduce((s, r) => s + r[x]!.reduce((a, v) => a + v, 0), 0) / spine.length / 3,
  );
  const at = (css: number) => cols[Math.floor((8 + css) * dpr)]!;
  const around = [-8, -7, -6, -5, 5, 6, 7].map(at);
  const base = around.reduce((a, v) => a + v, 0) / around.length;
  const seam = Math.max(...[-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((css) => Math.abs(at(css) - base)));
  return { left: run(0, 1), right: run(row.length - 1, -1), seam };
};

// 1.25: a zoomed page or a scaled screen puts the spine across a device pixel, where the line showed (#207)
for (const dpr of [1, 1.25, 2]) {
  test(`a Spread's Board is as wide on the left as on the right, and nothing marks the spine, at rest and after a Turn, DPR ${dpr} (#207)`, async ({
    browser,
  }) => {
    test.slow(); // up to 28 s of the default 30 s on CI (#380)
    const context = await browser.newContext({
      viewport: sizes.desktop,
      deviceScaleFactor: dpr,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    // plain Pages (the placeholders' own border would draw a line at the spine): the Pages' shape, at the copy's size
    await page.route(/\/books\/placeholder-two\/[0-9a-f]+-(\d+)\.(webp|avif)$/, (route) => {
      const long = Number(/-(\d+)\.\w+$/.exec(route.request().url())![1]);
      const { w, h } = stored('placeholder-two').pages[0]!;
      return route.fulfill({
        contentType: 'image/png',
        body: plainPng(Math.round((long * w) / h), long, [232, 228, 220]),
      });
    });
    await open(page, two, sizes.desktop);
    const check = async (at: string) => {
      const e = await spreadEdges(page);
      expect(Math.abs(e.left - e.right), `${at}: ${JSON.stringify(e)}`).toBeLessThanOrEqual(1);
      expect(e.seam, `${at}: ${JSON.stringify(e)}`).toBeLessThan(0.01);
    };
    const turns = endStep(two) - 1;
    for (let i = 1; i <= turns; i++) {
      await turn(page, i, turns); // the Spreads, then the End card
      if (i === 1) {
        // the spine and the Board round it, for the PR's before/after
        const p = await pageBox(page);
        await page.screenshot({
          path: `screenshots/spine-dpr${dpr}.png`,
          clip: { x: p.x - 24, y: p.y - 24, width: 48, height: 72 },
        });
      }
      // the End card is no Page of the still image: its own test compares it with its picture there (#424)
      if (i < turns) await check(`Turn ${i}`);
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

// #295: the landscape Book's Cover, in its own shape, is a few px narrower than the Board's outline under it: the Board showed past
// the closed Cover, and the left Board widened when the Cover landed. Plain images, so the Board's colour shows only where it is.
for (const dpr of [1, 2]) {
  test(`the landscape Book shows no Board past the closed Cover, and its Spread's Board is as wide left as right, DPR ${dpr} (#295)`, async ({
    browser,
  }) => {
    test.slow(); // up to 25 s of the default 30 s on CI (#380)
    const context = await browser.newContext({
      viewport: sizes.desktop,
      deviceScaleFactor: dpr,
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    await page.route(/\/books\/placeholder-three\/[0-9a-f]+-(\d+)w?\.(webp|avif)$/, (route) => {
      const long = Number(/-(\d+)w?\.\w+$/.exec(route.request().url())![1]);
      const { w, h } = stored('placeholder-three').pages[0]!;
      return route.fulfill({
        contentType: 'image/png',
        body: plainPng(long, Math.round((long * h) / w), [232, 228, 220]),
      });
    });
    await open(page, three, sizes.desktop);
    /** Columns (device px) right of the closed Cover's right edge, down its middle half, that are not the background. */
    const boardRightOfCover = async (at: string) => {
      const c = await closedBook(page);
      const px = await pixels(page, { x: c.x + c.width, y: c.y + c.height * 0.25, width: 8, height: c.height * 0.5 });
      const columns = px[0]!.map((_, x) => px.map((r) => r[x]!));
      expect
        .soft(
          columns.filter((col) => col.some((p) => p.some((v, ch) => Math.abs(v - columns.at(-1)![0]![ch]!) > 0.02)))
            .length,
          `Board right of the closed Cover, ${at}`,
        )
        .toBe(0);
    };
    const spread = async (at: string) => {
      const e = await spreadEdges(page);
      expect.soft(Math.abs(e.left - e.right), `${at}: ${JSON.stringify(e)}`).toBeLessThanOrEqual(1);
    };
    await boardRightOfCover('on a direct visit');
    await turn(page, 1, endStep(three) - 1);
    await spread('the first Spread');
    await prev(page).click();
    await expect(counter(page)).toContainText('1 /');
    await frames(page);
    await boardRightOfCover('after a Turn back');
    // animated: the Cover Turns as a stiff board, then lands as the left Board
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openCover(page);
    await expect(counter(page)).toContainText('2 /');
    await expect(async () => {
      await expect(page.locator('.book-still')).toBeVisible(); // landed
      await spread('after an animated Cover Turn');
    }).toPass();
    await prev(page).click();
    await expect(counter(page)).toContainText('1 /');
    await expect(async () => {
      await expect(page.locator('.book-still')).toBeVisible();
      await boardRightOfCover('after an animated Turn back');
    }).toPass();
    await context.close();
  });
}

/** An area's mean colour, linear. */
const mean = async (page: Page, box: { x: number; y: number; width: number; height: number }) => {
  const g = await grid(page, box, 4);
  return [0, 1, 2].map((ch) => g.filter((_, i) => i % 3 === ch).reduce((a, v) => a + v, 0) / (g.length / 3));
};
/** Within the Board's faint grain (up to 10% darker) of `hex`, and `off` more either way (linear light). */
const near = (lin: number[], hex: string, off = 0.005) =>
  [1, 3, 5].every((k, ch) => {
    const v = parseInt(hex.slice(k, k + 2), 16) / 255;
    const want = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    return lin[ch]! <= want * 1.01 + off && lin[ch]! >= want * 0.88 - off;
  });

/** Turns to the `n`th of `m` Turns (the last one shows the End card) and waits until it is drawn: the Cover by a click on it, the rest by ›. */
const turn = async (page: Page, n: number, m: number) => {
  if (n === 1) await openCover(page);
  else await next(page).click();
  if (n < m) await expect(counter(page)).toContainText(`${n + 1} /`);
  else await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
  await frames(page);
};

test('arrow keys Turn', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(2, one));
  await page.keyboard.press('ArrowLeft');
  await expect(counter(page)).toContainText(stepAt(1, one));
});

// An animated Turn lands about 1.1 s after the click (its spring runs in real time, so a slow frame does not shorten it);
// a committed Turn is reported at the click, not after a frame draws (#142: up to 1.6 s on a loaded machine), so 500 ms is
// before the Sheet lands even on a loaded runner.
const beforeLanding = { timeout: 500 };

test('the counter follows the click on the Cover and each one on › and ‹, before the Sheet lands', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await openCover(page);
  await expect(counter(page)).toContainText(stepAt(2, one), beforeLanding);
  await next(page).click();
  await expect(counter(page)).toContainText(stepAt(3, one), beforeLanding);
  await prev(page).click();
  await expect(counter(page)).toContainText(stepAt(2, one), beforeLanding);
});

// #195: the canvas is see-through where no Sheet lies yet (the left of a Spread while the Cover Turns), so the still
// image under it must not show the Page the Turn is heading for
test('while a Sheet is in flight the still image under the canvas is hidden, from the frame the Turn is counted', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, two);
  await expect(counter(page)).toContainText('1 / ');
  await page.evaluate(() => {
    const w = window as unknown as { seen: { counted: boolean; still: boolean }[] };
    w.seen = [];
    const tick = () => {
      const counted = !!document.querySelector('.book-counter:not(:empty)')?.textContent?.startsWith('2 /');
      const still = [...document.querySelectorAll('.book-still, .book-closed')].some((e) =>
        e.checkVisibility({ visibilityProperty: true }),
      );
      w.seen.push({ counted, still });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await openCover(page);
  const seen = () => page.evaluate(() => (window as unknown as { seen: { counted: boolean; still: boolean }[] }).seen);
  // shown again once the Sheet lands, under the drawn canvas
  await expect.poll(async () => (await seen()).at(-1)).toEqual({ counted: true, still: true });
  expect((await seen()).find((f) => f.counted)).toEqual({ counted: true, still: false });
});

// #68: the canvas is blank until the first Page is drawn, so an End card placed under it before then shows through
for (const [kind, title, viewport] of [
  ['a Book on a phone', 'Книга-заглушка', sizes.phone],
  ['a Book on a desktop', 'Кніга-заглушка', sizes.desktop],
] as const) {
  test(`opening ${kind} from the Shelf with slow Page images never shows the End card before the counter`, async ({
    page,
  }) => {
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

test('turning onto the End card shows it before the Sheet lands; closing the Book disables ›, turning back re-enables it', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  const last = endStep(one) - 1; // the last Spread
  await openCover(page);
  for (let n = 3; n <= last; n++) await next(page).click();
  await expect(counter(page)).toContainText(stepAt(last, one));
  await next(page).click();
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false', beforeLanding);
  await next(page).click();
  await expect(next(page)).toBeDisabled(beforeLanding);
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'true', beforeLanding);
  await expect(page.locator('.book-still')).toBeVisible({ timeout: 20_000 }); // landed
  await openBackCover(page);
  await expect(next(page)).toBeEnabled(beforeLanding);
});

// #69: from the middle the Page's outer edge eases to the finger; the release rule is unchanged.
// A Turn counts at release, so the counter shows each decision without waiting for the Sheet to land.
for (const [name, path, viewport, past, size] of [
  ['phone', one, sizes.phone, 0.1, 'page'],
  ['desktop', two, sizes.desktop, -0.4, 'spread'], // past the spine, over the left Page
] as const) {
  test(`${name}: a drag from the middle of the Page past the middle Turns, a short one springs back`, async ({
    page,
  }) => {
    test.slow(); // two animated drags in CI's software WebGL
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, path, viewport);
    const second = stepAt(2, path, size);
    await drag(page, 0.6, past);
    await expect(counter(page)).toContainText(second, { timeout: 20_000 });
    await drag(page, 0.6, 0.55);
    await expect(counter(page)).toContainText(second);
  });
}

// #70: the canvas covers the screen, so a lifted Sheet is drawn over the Title rows (and the ‹ › row), not cut off at
// the Book's box.
test('a corner dragged over the Title rows is drawn there', async ({ page }) => {
  test.slow(); // an animated drag in CI's software WebGL: 22–27 s of the default 30 s
  await open(page, one);
  await openCover(page); // the Book open on a Spread: the right Page's corner Turns
  await expect(counter(page)).toContainText(stepAt(2, one));
  const box = await pageBox(page);
  // the Title rows above the Spread
  const rows = (await page.locator('.book-titles:visible').boundingBox())!;
  const over = { ...rows, x: box.x - box.width, width: 2 * box.width };
  const before = await grid(page, over);
  const y = box.y + box.height * 0.05;
  await page.mouse.move(box.x + box.width * 0.95, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, y, { steps: 3 }); // a Turn, not a Switch: the axis locks horizontal
  await page.mouse.move(box.x + box.width * 0.1, over.y + over.height / 2, { steps: 3 });
  // in CI's software WebGL one screenshot can take seconds: 5 s left the poll a single look (#190)
  await expect.poll(async () => meanDiff(await grid(page, over), before), { timeout: 15_000 }).toBeGreaterThan(0.02);
  await page.mouse.up();
});

test('a click on the back link, over the canvas that covers the screen (#70), returns to the home screen', async ({
  page,
}) => {
  await open(page, one, sizes.phone);
  await page.getByRole('link', { name: en.Book.back }).click();
  await expect(page).toHaveURL(/\/en$/);
});

test('reduced motion: a Turn is an instant change', async ({ page }) => {
  await open(page, one);
  await openCover(page);
  await page.waitForTimeout(100);
  const clip = await pageBox(page); // the canvas covers the screen, the ‹ › row and its transitions too (#70)
  const a = await page.screenshot({ clip });
  await page.waitForTimeout(100);
  expect((await page.screenshot({ clip })).equals(a)).toBe(true); // nothing moves any more
  await expect(counter(page)).toContainText(stepAt(2, one));
});

test('the language switcher changes only the text: the Book, its canvas and its Page or End card stay as they are', async ({
  page,
}) => {
  await open(page, one);
  await openCover(page);
  await expect(counter(page)).toContainText(stepAt(2, one));
  // the Screen and the curl's canvas now; a switch that rebuilt them (a navigation, #188) would leave these behind
  const mark = () =>
    page.evaluate(() => document.querySelectorAll('main, canvas').forEach((e) => Object.assign(e, { kept: true })));
  const kept = () =>
    page.evaluate(() =>
      ['main', 'canvas'].map((s) =>
        [...document.querySelectorAll(s)].filter((e) => e.checkVisibility()).every((e) => 'kept' in e),
      ),
    );
  const switchTo = async (locale: 'pl' | 'en') => {
    await page.getByRole('button', { name: /: / }).click();
    await page.getByRole('menuitem', { name: endonyms[locale], exact: true }).click();
    await expect(page).toHaveURL(`/${locale}/books/placeholder-one`);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
  };
  await mark();
  await switchTo('pl');
  await expect(page.getByText('Po rosyjsku')).toBeVisible();
  await expect(counter(page)).toContainText(stepAt(2, one));
  expect(await kept()).toEqual([true, true]);
  const nextPl = page.getByRole('button', { name: pl.Book.next });
  for (let n = 3; n <= endStep(one); n++) await nextPl.click();
  await expect(page.locator('.end-card:visible h2')).toHaveText(pl.Book.endTitle);
  await switchTo('en');
  await expect(page.locator('.end-card:visible h2')).toHaveText(en.Book.endTitle);
  await expect(counter(page)).toHaveText(`${stepAt(endStep(one), one)}${en.Book.endTitle}`);
  expect(await kept()).toEqual([true, true]);
});

// every real Book has a description in every Site language, so none falls back here (`localizeElement`'s unit test does)
test('ⓘ opens the Book info in the Site language; keys do not Turn while it is open', async ({ page }) => {
  await open(page, '/pl/books/placeholder-three');
  const steps = await counter(page).textContent();
  await page.getByRole('button', { name: pl.Book.info }).click();
  const info = page.getByRole('dialog', { name: 'Ещё одна заглушка' });
  await expect(info).toBeVisible();
  await expect(info.getByText('Książka zastępcza do prac nad stroną.')).not.toHaveAttribute('lang');
  // keys while the Book info is open do not Turn, wherever focus is (it moves in a frame after it opens)
  await info.press('ArrowRight');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press('ArrowRight');
  // a Turn would show within a few frames (reduced motion)
  await page.evaluate(
    () =>
      new Promise((r) => {
        let n = 5;
        const f = () => (--n ? requestAnimationFrame(f) : setTimeout(r));
        requestAnimationFrame(f);
      }),
  );
  await expect(counter(page)).toHaveText(steps!);
  await page.keyboard.press('Escape');
  await expect(info).toBeHidden();
});

test('the Book info is a box in the middle of the Screen over a veil: the printed Title, Translated title, Book language and description in that order, in a column no wider than the intro; ✕ and Esc close it and focus returns to ⓘ', async ({
  page,
}) => {
  await page.setViewportSize(sizes.desktop);
  await page.goto('/en');
  const intro = await page.locator('main > p').evaluate((p) => parseFloat(getComputedStyle(p).maxWidth));
  await open(page, three);
  const infoButton = page.getByRole('button', { name: en.Book.info });
  await infoButton.click();
  const info = page.getByRole('dialog', { name: 'Ещё одна заглушка' });
  await expect(info).toBeVisible();
  await expectCentredOverVeil(page, sizes.desktop);
  const rows = ['Ещё одна заглушка', 'Placeholder Book 3', 'In Russian', 'A placeholder Book for development.'].map(
    (t) => info.getByText(t, { exact: true }),
  );
  const boxes = await Promise.all(rows.map(async (r) => (await r.boundingBox())!));
  for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.y).toBeGreaterThan(boxes[i - 1]!.y);
  for (const b of boxes) expect(b.width).toBeLessThanOrEqual(intro);
  await expect(rows[0]!).toHaveAttribute('lang', 'ru');

  await info.getByRole('button', { name: en.Book.close }).click();
  await expect(info).toBeHidden();
  await expect(infoButton).toBeFocused();
  await infoButton.click();
  await expect(info).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(info).toBeHidden();
  await expect(infoButton).toBeFocused();
});

for (const locale of ['ru', 'be', 'pl', 'en'])
  test(`${locale}: the Book info opens with its font in, and splits no word (#389)`, async ({ page }) => {
    await page.setViewportSize(sizes.phone);
    await page.goto(`/${locale}`);
    await hydrated(page);
    // the frame the box is first there: its font is in, so nothing changes in sight
    await page.evaluate(() => {
      new MutationObserver((_, seen) => {
        const info = document.querySelector('.book-info');
        if (!info) return;
        seen.disconnect();
        const { fontFamily } = getComputedStyle(info);
        document.body.dataset.info = `${fontFamily} ${document.fonts.check(`16px ${fontFamily}`, info.textContent)}`;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.locator('.shelf li button').first().click();
    await expect(page.locator('body')).toHaveAttribute('data-info', /Literata.* true$/);
    // a word on two lines has two boxes at different heights; a hyphen that is printed may end a line
    const split = await page.locator('.book-description').evaluate((el) => {
      const words: string[] = [];
      const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = nodes.nextNode(); node; node = nodes.nextNode())
        for (const word of node.textContent!.matchAll(/[^\s-]+/g)) {
          const range = document.createRange();
          range.setStart(node, word.index);
          range.setEnd(node, word.index + word[0].length);
          if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) words.push(word[0]);
        }
      return words;
    });
    expect(split).toEqual([]);
  });

test('the Book info follows the Site language with no reload', async ({ page }) => {
  await open(page, three);
  const info = page.getByRole('dialog', { name: 'Ещё одна заглушка' });
  await page.getByRole('button', { name: en.Book.info }).click();
  await expect(info.getByText('In Russian')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /: / }).click();
  await page.getByRole('menuitem', { name: endonyms.pl, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await page.getByRole('button', { name: pl.Book.info }).click();
  await expect(info.getByText('Po rosyjsku')).toBeVisible();
  await expect(info.getByText('Placeholder Book 3')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /: / }).click();
  await page.getByRole('menuitem', { name: endonyms.ru, exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await page.locator('[data-slot=dialog-trigger]').click();
  await expect(info).toBeVisible();
  await expect(info.getByText('Placeholder Book 3')).toBeHidden(); // no Translated title in the Book language
});

// the Book info (and the Book screen behind it) in every Site language, for the PR's before/after
for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA']) {
  for (const size of ['phone', 'desktop'] as const) {
    test(`Book info screenshot: ${locale}, ${size}`, { tag: '@screenshots' }, async ({ page }) => {
      await open(page, `/${locale}/books/placeholder-three`, sizes[size]);
      const infoButton = page.locator('[data-slot=dialog-trigger]');
      await infoButton.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1'); // its fade-in is over
      await page.screenshot({ path: `screenshots/book-info-${locale}-${size}.png` });
    });
  }
}

for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA']) {
  for (const [size, viewport] of Object.entries(sizes)) {
    test(`Book screen screenshot: ${locale}, ${size}`, { tag: '@screenshots' }, async ({ page }) => {
      await open(page, `/${locale}/books/placeholder-two`, viewport);
      await page.screenshot({ path: `screenshots/book-${locale}-${size}.png` });
    });
  }
}

// the landscape Book's outer edges (#295), closed after a Turn back and open, for the PR's before/after
for (const size of ['phone', 'desktop'] as const) {
  test(`landscape Book edge screenshots: ${size}`, { tag: '@screenshots' }, async ({ browser }) => {
    const context = await browser.newContext({ viewport: sizes[size], deviceScaleFactor: 2, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await open(page, three, sizes[size]);
    await turn(page, 1, endStep(three, size === 'phone' ? 'page' : 'spread') - 1);
    const p = await pageBox(page);
    const left = size === 'phone' ? p.x : p.x - p.width;
    const edge = (x: number) => ({ x: x - 16, y: p.y + p.height / 2 - 24, width: 32, height: 48 });
    await page.screenshot({ path: `screenshots/landscape-open-${size}.png` });
    await page.screenshot({
      path: `screenshots/landscape-open-left-edge-${size}.png`,
      clip: edge(left - Math.floor(BOARD * p.width)),
    });
    await page.screenshot({
      path: `screenshots/landscape-open-right-edge-${size}.png`,
      clip: edge(p.x + p.width + Math.floor(BOARD * p.width)),
    });
    await prev(page).click();
    await expect(counter(page)).toContainText('1 /');
    await frames(page);
    const c = await closedBook(page);
    await page.screenshot({ path: `screenshots/landscape-closed-${size}.png` });
    if (size === 'desktop')
      // off a phone's screen (#426)
      await page.screenshot({ path: `screenshots/landscape-closed-right-edge-${size}.png`, clip: edge(c.x + c.width) });
    await context.close();
  });
}

// the Book frame (#154) at the Cover, a Page and the End card, for the PR's before/after
for (const size of ['phone', 'desktop'] as const) {
  test(`Book frame screenshots: ${size}`, { tag: '@screenshots' }, async ({ page }) => {
    // the Shelf's Cover objects, to set beside the opened Cover (#198)
    await page.setViewportSize(sizes[size]);
    await page.goto('/en');
    await expect(page.locator('.shelf[data-rise]')).toHaveCount(0); // the Covers are up
    await page.screenshot({ path: `screenshots/frame-shelf-${size}.png` });
    const book = size === 'phone' ? one : two;
    await open(page, book, sizes[size]);
    const turns = endStep(book, size === 'phone' ? 'page' : 'spread') - 1; // to the End card
    let done = 0;
    for (const [at, n] of Object.entries({ cover: 0, page: 1, 'page-2': 2, end: turns })) {
      while (done < n) await turn(page, ++done, turns);
      await page.screenshot({ path: `screenshots/frame-${at}-${size}.png` });
    }
  });
}

/** A PNG's mean colours in linear light on an n×n grid, from every px: the browser's own scaling skips some of a large one. */
const cells = (page: Page, png: string, n: number) =>
  page.evaluate(
    async ([png, n]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const [w, h] = [img.naturalWidth, img.naturalHeight];
      const c = new OffscreenCanvas(w, h).getContext('2d')!;
      c.drawImage(img, 0, 0);
      const { data } = c.getImageData(0, 0, w, h);
      const lin = Array.from({ length: 256 }, (_, i) => {
        const v = i / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      const px = (cell: number, size: number) => {
        const from = Math.floor((cell * size) / n);
        return [from, Math.max(from + 1, Math.floor(((cell + 1) * size) / n))] as const; // one at least, of a thin strip
      };
      return Array.from({ length: n * n * 3 }, (_, i) => {
        const [[x0, x1], [y0, y1]] = [px(Math.floor(i / 3) % n, w), px(Math.floor(i / 3 / n), h)];
        let sum = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += lin[data[4 * (y * w + x) + (i % 3)]!]!;
        return sum / ((x1 - x0) * (y1 - y0));
      });
    },
    [png, n] as const,
  );
/** A Page-sized area's colours on an n×n grid (inset from the edges), in linear light, from a screenshot. */
const grid = async (page: Page, box: { x: number; y: number; width: number; height: number }, n = 24) => {
  const inset = 0.05;
  const clip = {
    x: box.x + box.width * inset,
    y: box.y + box.height * inset,
    width: box.width * (1 - 2 * inset),
    height: box.height * (1 - 2 * inset),
  };
  return cells(page, (await page.screenshot({ clip })).toString('base64'), n);
};
const mirror = (g: number[], n = 24) =>
  g.map((_, i) => {
    const [px, ch] = [Math.floor(i / 3), i % 3];
    return g[3 * (Math.floor(px / n) * n + (n - 1 - (px % n))) + ch]!;
  });
/**
 * The mean difference of two grids. Its limits below are ADR-0009's: twice the largest of the differences measured on CI's
 * software WebGL and on the Mac's GPU, there on the real Books too, whose pictures differ more (#306); but 0.001 at least,
 * an eighth of one step of a light colour.
 */
const meanDiff = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]!), 0) / a.length;

test('the last Sheet of a Spread Book has no back Page: its left half shows the last Page see-through, at rest and pressed', async ({
  page,
}) => {
  test.skip(hasEndpaper(two), 'the endpaper lies there');
  await open(page, two); // the Cover and an even number of Pages: the last Sheet has a front only
  const lastSpread = endStep(two) - 1;
  await openCover(page);
  for (let n = 3; n <= lastSpread; n++) await next(page).click();
  await expect(counter(page)).toContainText(stepAt(lastSpread, two));
  const right = await pageBox(page);
  const last = await grid(page, right); // the last Page, flat on the right
  await next(page).click();
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
  const left = { ...right, x: right.x - right.width };
  // the Sheet's back in flight: the front mirrored, mixed with white, a little darker (DEFAULTS backWhite, backShade)
  const seeThrough = mirror(last).map((v) => (1 - DEFAULTS.backShade) * (v + (1 - v) * DEFAULTS.backWhite));
  await expect.poll(async () => meanDiff(await grid(page, left), seeThrough)).toBeLessThan(0.0045);
  // a press on the left half hands the Sheet to the mesh (held, in flight), which draws its back the same way
  await page.mouse.move(left.x + left.width * 0.5, left.y + left.height * 0.5);
  await page.mouse.down();
  await frames(page); // the frame that draws the press
  expect(meanDiff(await grid(page, left), seeThrough)).toBeLessThan(0.0045);
  await page.mouse.up();
  // the Book's still image under the curl, what a language switch shows until the new curl draws, matches it: no blink
  // (#188; the old sRGB opacity stand-in was 0.0045 off on these light placeholder Pages, more on darker ones)
  const curl = await grid(page, left);
  await page.addStyleTag({ content: '.book-view { visibility: hidden !important }' });
  await frames(page);
  expect(meanDiff(await grid(page, left), curl)).toBeLessThan(0.001);
});

test('the endpaper lies across the last Spread as across the first: beside the End card its left half, at rest, in the still image and pressed (#459)', async ({
  page,
}) => {
  expect(hasEndpaper(three)).toBe(true);
  await open(page, three);
  await openCover(page);
  const right = await pageBox(page);
  const left = { ...right, x: right.x - right.width };
  await frames(page);
  const first = await grid(page, left);
  const end = endStep(three);
  for (let n = 3; n <= end; n++) {
    await next(page).click();
    await expect(counter(page)).toContainText(stepAt(n, three));
  }
  await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
  await expect.poll(async () => meanDiff(await grid(page, left), first)).toBeLessThan(0.001);
  // the Book's still image, one drawing with its side of the cube
  const hide = await page.addStyleTag({ content: '.book-view { visibility: hidden !important }' });
  await frames(page);
  expect(meanDiff(await grid(page, left), first)).toBeLessThan(0.0014);
  await expect(page.locator('.book-still .see-through')).toHaveCount(0);
  await hide.evaluate((el) => (el as HTMLElement).remove());
  // held, the Sheet's back is drawn by the mesh
  await page.mouse.move(left.x + left.width * 0.5, left.y + left.height * 0.5);
  await page.mouse.down();
  await frames(page);
  expect(meanDiff(await grid(page, left), first)).toBeLessThan(0.001);
  await page.mouse.up();
});

test('a Cover of another shape than its Pages (placeholder-three, #67): the Book takes the Pages’ shape, the Cover keeps its own unless that falls short of the Board (#154, #198, #295)', async ({
  page,
}) => {
  test.slow(); // held and animated Switches in CI's software WebGL
  // landscape Pages and a squarer Cover, as a Print PDF Cover with a turn-in comes out of the import
  const { cover, pages } = stored('placeholder-three');
  const pageAspect = pages[0]!.w / pages[0]!.h;
  // on a phone, one Page: on desktop the closed Book's box is the whole Spread
  await open(page, three, sizes.phone);
  const box = await pageBox(page);
  expect(box.width / box.height).toBeCloseTo(pageAspect, 2);
  const { large } = await closedPlaces(page, three, 'cover', 'page');

  // the cube's static face of that Cover, part of the way into a Switch from placeholder-two: it is as large as the
  // closed Book (#426) and keeps its own shape, nothing cropped, as the curl draws it (#198), but reaches the Board's
  // edge at least: this Cover is a little narrower, so it is widened to the edge (#295)
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, two, sizes.phone);
  const face = page.locator('.cube [data-face=to]');
  /** Holds the next Book part of the way up, reads the size of `part` of it as laid out, then lets it fall back. */
  const held = async (part: string) => {
    const move = await pressAt(page, 0.5, 0.8);
    await move(0.5, 0.65);
    await expect(face.locator('img').last()).toBeVisible();
    const size = await face.locator(part).evaluate((el: HTMLElement) => [el.offsetWidth, el.offsetHeight] as const);
    await page.waitForTimeout(300); // held still: not a flick
    await move(0.5, 0.65, 1);
    await page.mouse.up();
    await landed(page);
    await expect(page).toHaveURL(two);
    return size;
  };
  const [cw, ch] = await held('.face-cover');
  expect([cw, ch]).toEqual([large.width, large.height]);
  expect(cw / ch).toBeCloseTo(cover.w / cover.h, 1); // within ~1% of its own shape

  // and open, its Pages keep theirs
  await page.keyboard.press('ArrowDown');
  await landed(page);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(2, three, 'page'), { timeout: 20_000 });
  await liesStill(page);
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(two);
  await landed(page);
  const [w, h] = await held('.cube-page');
  expect(w / h).toBeCloseTo(pageAspect, 2);
});

/**
 * The shadow left of the Cover while it Turns, on the bare background: read where the Book is on the picture, as it moves
 * and shrinks while it opens (#426). `dark` enough, `even` from the Page's middle up, and as high as the Cover at the spine.
 */
const leftShadow = async (page: Page, cover: Outline) => {
  const middle = Math.round(cover.y + cover.height / 2);
  // one picture for all of it: in CI's software drawing each waits long behind a held Sheet's frames
  const seen = await pixels(page, { x: 0, y: 0, width: Math.round(cover.x + cover.width), height: middle + 1 });
  const row = seen[middle]!;
  const bare = seen[Math.round(page.viewportSize()!.height / 4)]![2]!;
  /** How light the background is at a px, 1 with no shadow on it; null where it is not the background. */
  const light = (c: number[]) => {
    const [r, g, b] = c.map((v, ch) => v / bare[ch]!) as [number, number, number];
    return Math.max(r, g, b) - Math.min(r, g, b) < 0.06 ? r : null;
  };
  const spine = row.findIndex((c) => light(c) === null); // the Cover starts there
  const upwards = (x: number) =>
    seen
      .slice(0, middle)
      .map((r) => light(r[x]!))
      .reverse();
  if (spine < 40) return { dark: false, even: false, toTheTop: false };
  const shade = upwards(Math.round(spine - cover.width * 0.055));
  const top = shade.findIndex((v, i) => i > 0 && v! - shade[i - 1]! > 0.05); // px above the middle
  const coverTop = upwards(spine + 3).findIndex((v) => v !== null);
  return {
    dark: shade[0]! < 0.8,
    even: top > 0 && Math.abs(shade[top - 3]! - shade[0]!) < 0.03,
    toTheTop: Math.abs(top - coverTop) <= 2,
  };
};

// #206: the Cover held at points of a drag, for the PR's before/after of its shadow; on a desktop also the shadow's check
for (const size of ['phone', 'desktop'] as const) {
  test(`Cover Turn frames: ${size}`, { tag: size === 'phone' ? '@screenshots' : [] }, async ({ page }) => {
    test.slow(); // a held drag in CI's software WebGL
    await open(page, size === 'phone' ? one : two, sizes[size]);
    // a desktop's closed Cover lies in the middle (#426); a phone's runs off the screen, so its drag goes by the Page
    const box = size === 'phone' ? await pageBox(page) : await closedBook(page);
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.95, y);
    await page.mouse.down();
    // CI checks only the shadow at 'low': the other poses and the screenshots are for a PR's before/after (#276)
    const poses = [
      ['low', 0.6],
      ['upright', 0.1],
      ['over', -0.5],
    ] as const;
    for (const [at, to] of process.env.CI ? poses.slice(0, 1) : poses) {
      await page.mouse.move(box.x + box.width * to, y, { steps: 3 });
      await frames(page);
      if (!process.env.CI) await page.screenshot({ path: `screenshots/cover-turn-${at}-${size}.png` });
      // the board's shadow on the empty left: as dark along the Board's top edge as across the Page's middle. The pose
      // eases to the pointer: slowly in CI's software WebGL
      if (size === 'desktop' && at === 'low')
        await expect
          .poll(() => leftShadow(page, box), { timeout: 45_000 })
          .toEqual({ dark: true, even: true, toTheTop: true });
    }
    await page.mouse.up();
  });
}

// #206: closing the Cover by drag ends on the closed Book, as a fresh visit shows it: no Page beside it
test('a drag on the back of the Cover closes the Book as a fresh visit shows it: nothing beside it', async ({
  page,
}) => {
  test.slow(); // an animated drag in CI's software WebGL
  await open(page, two);
  const clip = await pageBox(page);
  const both = { ...clip, x: clip.x - clip.width, width: 2 * clip.width }; // where the open Spread lies
  const closed = await grid(page, both);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openCover(page);
  await expect(counter(page)).toContainText(stepAt(2, two));
  await expect(page.locator('.book-still')).toBeVisible({ timeout: 20_000 }); // landed
  expect(meanDiff(await grid(page, both), closed)).toBeGreaterThan(0.02);
  await drag(page, -0.5, 0.9);
  await expect(counter(page)).toContainText(stepAt(1, two), { timeout: 20_000 });
  await expect.poll(async () => meanDiff(await grid(page, both), closed), { timeout: 15_000 }).toBeLessThan(0.0027);
  await page.waitForTimeout(1000);
  expect(meanDiff(await grid(page, both), closed)).toBeLessThan(0.0027); // and stays so once the Sheet lands
  await page.screenshot({ path: 'screenshots/cover-closed-by-drag-desktop.png' });
});

// #425: after the End card the Book closes on its real Back cover, printed on the back of the board the End card is on
/** The Back cover's stored picture on `grid`'s n×n grid, filling `box`: the `part` of it that is on the screen. */
const storedBack = async (page: Page, path: string, box: Outline, part: Outline, n = 24) => {
  const png = await page.evaluate(
    async ([url, aspect, from, share]) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const [w, h] = [
        Math.min(img.naturalWidth, img.naturalHeight * aspect),
        Math.min(img.naturalHeight, img.naturalWidth / aspect),
      ];
      const [x, y] = [(img.naturalWidth - w) / 2 + w * from, (img.naturalHeight - h) / 2];
      const wide = w * share;
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [Math.round(wide * 0.9), Math.round(h * 0.9)];
      const c = canvas.getContext('2d')!;
      c.drawImage(img, x + wide * 0.05, y + h * 0.05, wide * 0.9, h * 0.9, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png').split(',')[1]!;
    },
    [
      stored(path).backCover!.variants.toSorted((a, b) => b.w - a.w)[0]!.webp,
      box.width / box.height,
      (part.x - box.x) / box.width,
      part.width / box.width,
    ] as const,
  );
  return cells(page, png, n);
};

for (const [name, path, viewport, view] of [
  ['a portrait Book on a desktop', two, sizes.desktop, 'spread'],
  ['a landscape Book on a desktop', three, sizes.desktop, 'spread'],
  ['a portrait Book on a phone', one, sizes.phone, 'page'],
  ['a landscape Book on a phone', three, sizes.phone, 'page'],
] as const) {
  test(`the closed Book shows its Back cover whole and unmirrored, and nothing beside it, as its still image does: ${name} (#425)`, async ({
    page,
  }) => {
    await open(page, path, viewport);
    const { large } = await closedPlaces(page, path, 'backCover', view);
    const box = visible(page, large);
    // left and right of the closed Book, clear of the Cover too, whose width differs a little
    const cover = await closedBook(page);
    const [from, to] = [Math.min(cover.x, large.x) - 8, Math.max(cover.x + cover.width, large.x + large.width) + 8];
    const beside = [
      { ...large, x: 0, width: from },
      { ...large, x: to, width: viewport.width - to },
    ].filter((side) => side.width > 0); // none on a phone
    expect(beside).toHaveLength(view === 'spread' ? 2 : 0);
    const besides = () => Promise.all(beside.map((side) => grid(page, side)));
    const empty = await besides();
    const turns = endStep(path, view) - 1;
    for (let i = 1; i <= turns; i++) await turn(page, i, turns);
    await next(page).click();
    await expect(counter(page)).toContainText(stepAt(turns + 2, path, view));
    expect(await closedBook(page)).toEqual(large);
    const picture = await storedBack(page, path, large, box);
    await expect.poll(async () => meanDiff(await grid(page, box), picture)).toBeLessThan(0.03);
    // the spine is on the right: the picture mirrored is another one
    const shown = await grid(page, box);
    expect(meanDiff(shown, mirror(picture))).toBeGreaterThan(1.5 * meanDiff(shown, picture));
    for (const [i, side] of (await besides()).entries()) expect(meanDiff(side, empty[i]!)).toBeLessThan(0.001);
    if (!process.env.CI)
      await page.screenshot({
        path: `screenshots/back-cover-${path.split('/').at(-1)}-${view === 'spread' ? 'desktop' : 'phone'}.png`,
      });
    // the cube's face and the still image under the curl are one drawing
    const live = await grid(page, box);
    await page.addStyleTag({ content: '.book-view, .book-view * { visibility: hidden !important }' });
    await frames(page);
    expect(meanDiff(await grid(page, box), live)).toBeLessThan(0.006);
  });

  test(`buttons, keys, a tap, a drag and a swipe close the Book and open it again: ${name} (#425)`, async ({
    page,
  }) => {
    await open(page, path, viewport);
    const box = visible(page, (await closedPlaces(page, path, 'backCover', view)).large);
    const p = await pageBox(page);
    const end = endStep(path, view);
    for (let i = 1; i < end; i++) await turn(page, i, end - 1);
    const at = (n: number) => expect(counter(page)).toContainText(stepAt(n, path, view));
    const y = p.y + p.height * 0.06; // on the End card's art, clear of its contact row
    /** A drag from `from` to `to`, let go at rest. */
    const pull = async (from: number, to: number) => {
      await page.mouse.move(from, y);
      await page.mouse.down();
      await page.mouse.move(to, y, { steps: 3 });
      await page.waitForTimeout(300);
      await page.mouse.move(to, y);
      await page.mouse.up();
    };
    /** A swipe, let go on the move. Its events carry a finger's times: a slow machine sends the mouse's too far apart. */
    const swipe = (from: number, to: number) =>
      page.evaluate(
        ([from, to, y]) => {
          const target = document.elementFromPoint(from, y)!;
          const start = performance.now();
          const send = (type: string, k: number) => {
            const at = { clientX: from + k * (to - from), clientY: y, buttons: type === 'pointerup' ? 0 : 1 };
            const e = new PointerEvent(type, {
              ...at,
              pointerId: 1,
              pointerType: 'mouse',
              isPrimary: true,
              bubbles: true,
            });
            Object.defineProperty(e, 'timeStamp', { value: start + 100 * k });
            target.dispatchEvent(e);
          };
          send('pointerdown', 0);
          for (let i = 1; i <= 6; i++) send('pointermove', i / 6);
          send('pointerup', 1);
        },
        [from, to, y] as const,
      );
    const [outer, spine] = [p.x + p.width * 0.95, p.x];
    const [backOuter, backSpine] = [box.x + box.width * 0.1, box.x + box.width]; // clear of a phone's back swipe
    const ways: Record<string, [close: () => Promise<unknown>, open: () => Promise<unknown>]> = {
      // the closed Book covers ‹ on a desktop: it shows, and works, under a keyboard's focus (#426)
      buttons: [() => next(page).click(), () => (view === 'spread' ? prev(page).press('Enter') : prev(page).click())],
      keys: [() => page.keyboard.press('ArrowRight'), () => page.keyboard.press('ArrowLeft')],
      tap: [() => page.mouse.click(outer, y), () => page.mouse.click(backOuter, y)],
      drag: [
        () => pull(outer, view === 'spread' ? spine - p.width * 0.6 : p.x + p.width * 0.05),
        () => pull(backOuter, view === 'spread' ? backSpine + p.width * 0.6 : backSpine - box.width * 0.05),
      ],
      swipe: [() => swipe(outer, outer - p.width * 0.35), () => swipe(backOuter, backOuter + p.width * 0.35)],
    };
    for (const [way, [close, reopen]] of Object.entries(ways))
      await test.step(way, async () => {
        await at(end);
        await close();
        await at(end + 1);
        await frames(page);
        await reopen();
        await at(end);
        await frames(page);
      });
  });
}

test("the End card's contact row works on the open Book, and no key or press reaches it once the Book is closed (#425)", async ({
  page,
}) => {
  await toEndCard(page, two);
  const { mail, copy } = contactOf(page);
  const icon = (await copy.boundingBox())!;
  await copy.click({ trial: true });
  await next(page).click();
  await expect(counter(page)).toContainText(stepAt(endStep(two) + 1, two));
  await expect(mail).toHaveCount(0);
  await expect(copy).toHaveCount(0);
  await prev(page).focus();
  await page.keyboard.press('Shift+Tab'); // from ‹, which comes right after the End card's copy icon
  expect(await page.evaluate(() => !!document.activeElement!.closest('.end-card'))).toBe(false);
  const under = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.end-card'), [
    icon.x + icon.width / 2,
    icon.y + icon.height / 2,
  ] as const);
  expect(under).toBe(false);
  await openBackCover(page);
  await copy.click({ trial: true }); // open again, it works again
  await expect(mail).toBeVisible();
});

for (const [locale, { Book: texts }] of Object.entries({ ru, be, pl, en }))
  test(`${locale}: the counter counts the Back cover, and screen readers hear its name (#425)`, async ({ page }) => {
    await open(page, two.replace('/en/', `/${locale}/`));
    for (let n = 2; n <= steps(two); n++) {
      await page.keyboard.press('ArrowRight');
      await expect(counter(page)).toContainText(stepAt(n, two));
    }
    await expect(counter(page)).toHaveText(`${stepAt(steps(two), two)}${texts.backCover}`);
    await expect(page.getByRole('button', { name: texts.next })).toBeDisabled();
    await page.keyboard.press('ArrowRight'); // nothing comes after it
    await frames(page);
    await expect(counter(page)).toContainText(stepAt(steps(two), two));
  });

// #440: two fingers zoom the page, as anywhere; zoomed in, one finger moves the view
test.describe('pinch zoom, by touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: sizes.tablet });

  type Finger = { x: number; y: number };
  const touches = async (page: Page) => {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...fingers: Finger[]) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: fingers.map((f, id) => ({ ...f, id })) });
    return send;
  };
  const scale = (page: Page) => page.evaluate(() => visualViewport!.scale);
  /** Two fingers apart from the middle of the Page, `to` px each. */
  const pinch = async (page: Page, to = 160) => {
    const p = await pageBox(page);
    const [x, y] = [p.x + p.width / 2, p.y + p.height / 2];
    const send = await touches(page);
    await send('touchStart', { x: x - 30, y }, { x: x + 30, y });
    for (let d = 40; d <= to; d += 10) await send('touchMove', { x: x - d, y }, { x: x + d, y });
    await send('touchEnd');
  };

  test('two fingers on the Book zoom the page; one finger then moves the view, and ‹ › still Turn', async ({
    page,
  }) => {
    await open(page, one, sizes.tablet);
    await pinch(page);
    await expect.poll(() => scale(page)).toBeGreaterThan(1.5);
    await expect(page.locator('.book-screen')).toHaveAttribute('data-zoomed');
    await expect(counter(page)).toContainText('1 /');
    const left = () => page.evaluate(() => visualViewport!.offsetLeft);
    const before = await left();
    const send = await touches(page);
    await send('touchStart', { x: 250, y: 400 });
    for (const x of [230, 200, 170, 140, 110]) await send('touchMove', { x, y: 400 });
    await send('touchEnd');
    await expect.poll(left).toBeGreaterThan(before);
    await expect(counter(page)).toContainText('1 /');
    await next(page).dispatchEvent('click'); // wherever the view stands
    await expect(counter(page)).toContainText('2 /');
  });

  test('a second finger during a Turn lets the Page fall back', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, one, sizes.tablet);
    const p = await pageBox(page);
    const y = p.y + p.height / 2;
    const send = await touches(page);
    const first = (part: number) => ({ x: p.x + p.width * part, y });
    await send('touchStart', first(0.9));
    for (const part of [0.8, 0.6, 0.4]) await send('touchMove', first(part));
    await frames(page);
    await send('touchStart', first(0.4), { x: p.x + p.width * 0.7, y: y + 80 });
    await send('touchMove', first(0.3), { x: p.x + p.width * 0.7, y: y + 80 });
    await send('touchEnd');
    // the still image under the canvas shows again once every Sheet lies flat
    await expect(page.locator('.book-still, .book-closed').first()).toBeVisible();
    await expect(counter(page)).toContainText('1 /');
  });
});
