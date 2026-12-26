import { expect, test, type Locator, type Page } from './test';
import be from '../messages/be.json' with { type: 'json' };
import en from '../messages/en.json' with { type: 'json' };
import pl from '../messages/pl.json' with { type: 'json' };
import ru from '../messages/ru.json' with { type: 'json' };
import { counter, visit } from './book';
import { hydrated } from './hydrated';
import { E2E_OWNER } from '../playwright.config';
import { signInAsOwner } from './owner';
import { endStep } from './stored';

// Edit mode writes the Draft of the placeholder store; every run types new text, so a run never depends on the last one.
// All Edit mode tests stay in this file, so one worker runs them one after another and no two saves race for the Draft
// (`default` mode opts this file out of `fullyParallel`).
test.describe.configure({ mode: 'default' });

test.beforeEach(({ page }) => signInAsOwner(page));

test('the intro is edited in place: no layout shift, "Saved" on leaving it, kept on reload, not on the public home screen @release @edit', async ({
  page,
}) => {
  await page.goto('/en');
  const published = await page.locator('main > p').textContent();
  expect(published).toBeTruthy();

  await page.goto('/en/edit');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const intro = page.locator('p.editable');
  await expect(intro).toBeVisible();
  const before = await intro.boundingBox();
  await intro.click();
  await expect(intro).toBeFocused();
  expect(await intro.boundingBox()).toEqual(before);

  const text = `Placeholder intro ${Date.now()}`;
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
  expect(await intro.boundingBox()).toEqual(before); // one line before and after: still the same box
  await page.keyboard.press('Escape');
  await expect(intro).not.toBeFocused();
  await expect(page.getByRole('status')).toHaveText(en.Edit.saved);

  await page.reload();
  await expect(intro).toHaveText(text);
  await page.goto('/en');
  await expect(page.locator('main > p')).toHaveText(published!);
});

test('the language switcher changes the edited language in place: the text typed next is saved in that language (#188) @release @edit', async ({
  page,
}) => {
  await page.goto('/en/edit');
  await hydrated(page);
  const intro = page.locator('p.editable');
  const english = await intro.textContent();
  await page.getByRole('button', { name: /: / }).click();
  await page.getByRole('menuitem', { name: 'Polski', exact: true }).click();
  await expect(page).toHaveURL('/pl/edit');
  const type = async (text: string) => {
    await intro.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('status')).toHaveText(pl.Edit.saved);
  };
  const text = `Placeholder intro pl ${Date.now()}`;
  await type(text);
  await page.goto('/pl/edit');
  await expect(intro).toHaveText(text);
  await type('Ilustrowane książki dla dzieci.'); // the seed's (features/books/src/seed.ts): i18n.e2e.ts expects it once published
  await page.goto('/en/edit');
  await expect(intro).toHaveText(english!);
});

test('on a phone the edit home screen’s Shelf reaches both screen edges, as the public one does (#411) @release @edit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/edit');
  const list = page.getByRole('list', { name: 'Shelf' });
  await expect(list).toBeVisible();
  expect(await list.evaluate((el) => [el.getBoundingClientRect().left, el.clientWidth])).toEqual([0, 390]);
});

test('pasting formatted text inserts plain text @release @edit', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/en/edit');
  const intro = page.locator('p.editable');
  await page.evaluate(() =>
    navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob(['<b style="color: red">Bold</b> <i>placeholder</i>'], { type: 'text/html' }),
        'text/plain': new Blob(['Bold placeholder'], { type: 'text/plain' }),
      }),
    ]),
  );
  await intro.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+v');
  await expect(intro).toHaveText('Bold placeholder');
  expect(await intro.evaluate((el) => el.innerHTML)).toBe('Bold placeholder');
  // settle the save, so it cannot land after the next test has read the Draft
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText(en.Edit.saved);
});

/** Replaces the text of `field` with `text` (empty clears it) and leaves it, which saves when the text changed. */
async function retype(page: Page, field: Locator, text: string) {
  await hydrated(page);
  await field.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  if (text) await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

/** Clears `field` and waits for the save; a field already empty has nothing to save. */
async function clear(page: Page, field: Locator, messages: typeof en) {
  await expect(field).toBeVisible(); // the Screen streams in behind a Suspense boundary
  const had = await field.textContent();
  await retype(page, field, '');
  if (had) await expect(page.getByRole('status')).toHaveText(messages.Edit.saved);
}

/** A rich-text message as shown, and the text of its one tag: `Not saved. <retry>Try again</retry>`. */
const rich = (message: string) => ({
  text: message.replace(/<\/?\w+>/g, ''),
  tag: message.match(/<(\w+)>(.*)<\/\1>/)![2]!,
});

const missing = (messages: typeof en, languages: string) => messages.Edit.missing.replace('{languages}', languages);

/** The strip's visible items sit in one row: their vertical middles within a few px. */
/** The strip's buttons keep 4 px off its top and bottom edges, so none fills it from edge to edge (#293). */
async function expectButtonsInset(bar: Locator) {
  const box = (await bar.boundingBox())!;
  for (const button of await bar.getByRole('button').filter({ visible: true }).all()) {
    const b = (await button.boundingBox())!;
    expect(b.y - box.y, 'space above').toBeGreaterThanOrEqual(4);
    expect(box.y + box.height - (b.y + b.height), 'space below').toBeGreaterThanOrEqual(4);
  }
}

async function expectOneRow(bar: Locator) {
  const items = await bar
    .locator(':scope > * > *:visible')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
  const middle = (r: DOMRect) => r.top + r.height / 2;
  for (const r of items) expect(Math.abs(middle(r) - middle(items[0]!)), 'one row').toBeLessThan(4);
}

test('markers list the Site languages with no text and update as one gets text @release @edit', async ({ page }) => {
  await page.goto('/pl/edit');
  const intro = page.locator('p.editable');
  await clear(page, intro, pl);
  await page.goto('/en/edit');
  await expect(intro).toHaveAccessibleDescription(missing(en, 'pl'));
  await expect(page.locator('h1.editable')).toHaveAccessibleDescription('');

  // the marker follows the typing, before any save
  await intro.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Backspace');
  await expect(intro).toHaveAccessibleDescription(missing(en, 'pl · en'));
  await page.keyboard.type(`Placeholder intro ${Date.now()}`);
  await expect(intro).toHaveAccessibleDescription(missing(en, 'pl'));
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toHaveText(en.Edit.saved);

  await page.goto('/pl/edit');
  await expect(intro).toHaveAccessibleDescription(missing(pl, 'pl'));
  await retype(page, intro, `Placeholder intro pl ${Date.now()}`);
  await expect(intro).toHaveAccessibleDescription('');
  await expect(page.getByRole('status')).toHaveText(pl.Edit.saved);
});

test('a cleared field shows the fallback faded and keeps a line’s height @release @edit', async ({ page }) => {
  await page.goto('/en/edit');
  const fallback = await page.locator('p.editable').textContent();
  await page.goto('/pl/edit');
  const intro = page.locator('p.editable');
  await clear(page, intro, pl);
  await page.reload();
  await expect(intro).toBeVisible(); // the Screen streams in behind a Suspense boundary
  await expect(intro).toHaveText('');
  await expect(intro).toHaveAttribute('lang', 'en'); // the fallback's language, not the Site language
  const placeholder = await intro.evaluate((el) => {
    const before = getComputedStyle(el, '::before');
    return {
      content: before.content,
      opacity: Number(before.opacity),
      height: el.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(el).lineHeight),
    };
  });
  expect(placeholder.content).toBe(JSON.stringify(fallback));
  expect(placeholder.opacity).toBeLessThan(1);
  expect(placeholder.height).toBeGreaterThan(placeholder.line - 0.5); // sub-pixel rounding

  await retype(page, intro, `Placeholder intro pl ${Date.now()}`);
  await expect(page.getByRole('status')).toHaveText(pl.Edit.saved);
});

test('a save after another Owner’s write shows the conflict message and keeps the typed text @release @edit', async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto('/en/edit');
  await hydrated(page);
  const other = await browser.newContext({ baseURL });
  const otherPage = await other.newPage();
  await signInAsOwner(otherPage);
  await otherPage.goto('/en/edit');
  await retype(otherPage, otherPage.locator('h1.editable'), `Placeholder title ${Date.now()}`);
  await expect(otherPage.getByRole('status')).toHaveText(en.Edit.saved);
  await other.close();

  const intro = page.locator('p.editable');
  const text = `Placeholder intro ${Date.now()}`;
  await retype(page, intro, text);
  await expect(page.getByRole('status')).toHaveText(en.Edit.conflict);
  await expect(intro).toHaveText(text);
});

test('a failed save shows "Try again", and trying again saves @release @edit', async ({ page }) => {
  await page.goto('/en/edit');
  await hydrated(page);
  // the Server Action posts to the Screen's own URL
  await page.route('**/en/edit', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  const intro = page.locator('p.editable');
  const text = `Placeholder intro ${Date.now()}`;
  await retype(page, intro, text);
  const status = page.getByRole('status');
  await expect(status).toHaveText(rich(en.Edit.failed).text);
  await expect(intro).toHaveText(text);
  // on a phone the error's text is on a line under the strip, and "Try again" works there
  await page.setViewportSize({ width: 390, height: 844 });
  const bar = (await page.locator('.edit-bar').boundingBox())!;
  expect((await status.locator(':scope > span').boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);

  await page.unroute('**/en/edit');
  await status.getByRole('button', { name: rich(en.Edit.failed).tag }).click();
  await expect(status).toHaveText(en.Edit.saved);
  await page.reload();
  await expect(intro).toHaveText(text);
});

test('an expired session shows "You’ve been signed out" with a sign-in link, and keeps the typed text @release @edit', async ({
  page,
}) => {
  await page.goto('/en/edit');
  await hydrated(page);
  await signInAsOwner(page, Date.now() - 31 * 24 * 60 * 60 * 1000);
  const intro = page.locator('p.editable');
  const text = `Placeholder intro ${Date.now()}`;
  await retype(page, intro, text);
  const status = page.getByRole('status');
  await expect(status).toHaveText(rich(en.Edit.unauthorized).text);
  await expect(status.getByRole('link', { name: rich(en.Edit.unauthorized).tag })).toHaveAttribute(
    'href',
    '/en/sign-in',
  );
  await expect(intro).toHaveText(text);
});

test(
  'edit screen screenshots with markers: every Site language and the pseudo-language, phone and desktop',
  { tag: ['@edit', '@screenshots'] },
  async ({ page }) => {
    // a Site language with no intro, so every screen has a marker and Polish shows its faded fallback
    await page.goto('/pl/edit');
    const intro = page.locator('p.editable');
    await clear(page, intro, pl);

    const dictionaries = { ru, be, pl, en };
    for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA'] as const) {
      for (const [size, viewport] of Object.entries({
        phone: { width: 390, height: 844 },
        desktop: { width: 1280, height: 800 },
      })) {
        await page.setViewportSize(viewport);
        await page.goto(`/${locale}/edit`);
        await expect(intro).toBeVisible();
        if (locale === 'en-XA') await expect(intro).toHaveAccessibleDescription(/^\[pl .+~+\]$/);
        else await expect(intro).toHaveAccessibleDescription(missing(dictionaries[locale], 'pl'));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        // the marker sits right under its field, whatever the Screen's layout
        const [field, marker] = [await intro.boundingBox(), await page.locator('.missing').boundingBox()];
        expect(marker!.y - (field!.y + field!.height)).toBeGreaterThanOrEqual(0);
        expect(marker!.y - (field!.y + field!.height)).toBeLessThan(8);
        await expect(page.locator('.shelf[data-rise]')).toHaveCount(0); // the Covers are up
        await page.screenshot({ path: `screenshots/edit-${locale}-${size}.png`, fullPage: true });
      }
    }

    await page.goto('/pl/edit');
    await retype(page, intro, `Placeholder intro pl ${Date.now()}`);
    await expect(page.getByRole('status')).toHaveText(pl.Edit.saved);
  },
);

test('the Podcasts field spans the row like the © line’s, with no padding, clear of the © line; the public link keeps its touch target (#244) @release @edit', async ({
  page,
}) => {
  const podcasts = page.locator('.podcasts .editable');
  const copyright = page.locator('footer.editable');
  for (const [size, viewport] of Object.entries({
    phone: { width: 390, height: 844 },
    desktop: { width: 1280, height: 800 },
  })) {
    await page.setViewportSize(viewport);
    await page.goto('/en/edit');
    await podcasts.hover();
    await page.screenshot({ path: `screenshots/edit-podcasts-${size}.png` });
    const [field, line] = [(await podcasts.boundingBox())!, (await copyright.boundingBox())!];
    expect([field.x, field.width]).toEqual([line.x, line.width]);
    // the outlines sit 0.25rem outside each box
    expect(line.y - 4).toBeGreaterThanOrEqual(field.y + field.height + 4);
    expect(await podcasts.evaluate((el) => getComputedStyle(el).padding)).toBe('0px');
    expect(field.height).toBeLessThan(44); // one line of text, not the public link's touch target

    await page.goto('/en');
    expect((await page.locator('.podcasts a').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test('public Screens stay static: prerendered, never reading the session @release @edit', async ({ request }) => {
  for (const path of ['/en', '/en/books/placeholder-one']) {
    const res = await request.get(path);
    expect(res.headers()['x-nextjs-prerender'], path).toMatch(/^1\b/);
  }
});

test(
  'Discard changes, after the confirm, brings back the published text in place, with no reload',
  { tag: ['@release', '@edit', '@publish'] },
  async ({ page }) => {
    await page.goto('/en');
    const published = (await page.locator('main > p').textContent())!;
    await page.goto('/en/edit');
    await hydrated(page);
    await page.evaluate(() => Object.assign(window, { notReloaded: true }));
    const intro = page.locator('p.editable');
    await intro.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(`Discarded placeholder ${Date.now()}`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('status')).toHaveText(en.Edit.saved);

    await page.getByRole('button', { name: en.Edit.discard }).click();
    const dialog = page.getByRole('alertdialog', { name: en.Edit.discardConfirm });
    await dialog.getByRole('button', { name: en.Edit.discard }).click();
    await expect(dialog).toBeHidden();
    await expect(intro).toHaveText(published);
    await expect(page.getByRole('button', { name: en.Edit.publish })).toBeDisabled();
    expect(await page.evaluate(() => 'notReloaded' in window)).toBe(true);

    // the field saves again, with the Draft's new ETag: no conflict
    const text = `Kept placeholder ${Date.now()}`;
    await intro.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('status')).toHaveText(en.Edit.saved);
    await page.getByRole('button', { name: en.Edit.discard }).click();
    await dialog.getByRole('button', { name: en.Edit.discard }).click();
    await expect(intro).toHaveText(published);

    // the Discard happened on the server
    await page.reload();
    await expect(intro).toHaveText(published);
  },
);

// Publish changes the placeholder store's published intro: it only appends to it, so the seed text the i18n test
// looks for stays on the page, and publishes it back at the end. Publish copies the whole Draft, so it runs right
// after the Discard test, which leaves the Draft equal to the published document (tests in a file run in order).
test(
  'Publish: inactive with nothing to publish, active after an edit; the public home screen shows the new text',
  { tag: ['@release', '@edit', '@publish'] },
  async ({ page }) => {
    await page.goto('/en');
    const published = (await page.locator('main > p').textContent())!;
    const publish = page.getByRole('button', { name: en.Edit.publish });
    const intro = page.locator('p.editable');

    const publishIntro = async (text: string) => {
      await page.goto('/en/edit');
      await intro.click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type(text);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('status')).toHaveText(en.Edit.saved);
      await expect(publish).toBeEnabled();
      await publish.click();
      await expect(publish).toBeDisabled();
      await page.reload();
      await expect(publish).toBeDisabled();
      await page.goto('/en');
      await expect(page.locator('main > p')).toHaveText(text);
    };

    await publishIntro(`${published} ${Date.now()}`);
    await publishIntro(published);
  },
);

// Runs right after the Publish test, which leaves the Draft equal to the published document; publishes the seed text back.
// An empty language falls back to another one, as the © line does, so only no text in any Site language hides the link.
test(
  'the Podcasts link text is edited in place, and with no text in any Site language the link is hidden',
  { tag: ['@release', '@edit', '@publish'] },
  async ({ page }) => {
    const publish = page.getByRole('button', { name: en.Edit.publish });
    const field = page.locator('.podcasts .editable');
    const seeded = { ru: 'Подкасты ↗', be: 'Падкасты ↗', pl: 'Podcasty ↗', en: 'Podcasts ↗' };
    const setText = async (locale: string, text: string) => {
      await page.goto(`/${locale}/edit`);
      await field.click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      await page.keyboard.type(text);
      await page.keyboard.press('Escape');
      // the status speaks the Site language
      await expect(page.getByRole('status')).toHaveAttribute('data-status', 'saved');
    };
    const publishAll = async () => {
      await publish.click();
      await expect(publish).toBeDisabled();
    };

    for (const locale of Object.keys(seeded)) await setText(locale, '');
    await publishAll();
    await page.goto('/en');
    await expect(page.locator('.podcasts')).toHaveCount(0);

    for (const [locale, text] of Object.entries(seeded)) await setText(locale, text);
    await publishAll();
    await page.goto('/en');
    await expect(page.getByRole('link', { name: `Podcasts (${en.Link.newTab})` })).toHaveAttribute('target', '_blank');
  },
);

test.describe('the edit Book screen', () => {
  test.use({ reducedMotion: 'reduce' });

  const one = '/en/edit/books/placeholder-one';

  test('has no hint that a Page can be pulled (#477) @release @edit', async ({ page }) => {
    await visit(page, '/en/edit/books/placeholder-one');
    await expect(page.locator('.book-stage')).toBeVisible();
    await expect(page.locator('[data-hint]')).toHaveCount(0);
  });
  // by its attribute: an open Book info makes the rest of the page aria-hidden, and the End card has a status too
  const saved = (page: Page) => expect(page.locator('[role=status][data-status]')).toHaveText(en.Edit.saved);

  /** Replaces the text of the focused field and leaves it with Esc. */
  const type = async (page: Page, text: string) => {
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(text);
    await page.keyboard.press('Escape');
  };

  test('the Shelf on the edit home screen opens the edit Book screen @release @edit', async ({ page }) => {
    await page.goto('/en/edit');
    await page.getByRole('link', { name: 'Книга-заглушка' }).click();
    await page.waitForURL(one);
    await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('contenteditable', 'plaintext-only');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('the description is edited from the Shelf’s ⓘ: "Saved", and kept after a reload @release @edit', async ({
    page,
  }) => {
    await page.goto('/en/edit');
    await hydrated(page);
    const info = page
      .getByRole('list', { name: 'Shelf' })
      .getByRole('listitem')
      .nth(1)
      .getByRole('button', { name: en.Book.info });
    await info.click();
    const dialog = page.getByRole('dialog', { name: 'Кніга-заглушка' });
    const description = dialog.locator('[contenteditable]');
    await description.click();
    const text = `Placeholder description ${Date.now()}`;
    await type(page, text);
    await saved(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.reload();
    await hydrated(page);
    await info.click();
    await expect(description).toHaveText(text);
  });

  test('the description is edited in the Book info: "Saved", no language marked missing, and it is there after a reload @release @edit', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(one);
    await hydrated(page);
    const info = page.getByRole('button', { name: en.Book.info });
    await info.click();
    // a box in the middle of the phone, 1rem clear of its sides
    const box = (await page.getByRole('dialog').boundingBox())!;
    expect(box.x).toBe(16);
    expect(box.width).toBe(390 - 32);
    expect(Math.abs(box.y + box.height / 2 - 844 / 2)).toBeLessThanOrEqual(1);
    const description = page.getByRole('dialog').locator('[contenteditable]');
    // set as on the public site (#389)
    await expect(description).toHaveCSS('font-family', /Literata/);
    await expect(description).toHaveCSS('font-size', '17px');
    await expect(description).toHaveCSS('hyphens', 'none');
    await expect(description).toHaveCSS('text-align', 'start');
    // the field fills the window's text column, at both sizes (#427)
    for (const [width, height, side] of [
      [1280, 800, 32],
      [390, 844, 24],
    ] as const) {
      await page.setViewportSize({ width, height });
      const [around, field] = [(await page.getByRole('dialog').boundingBox())!, (await description.boundingBox())!];
      expect([field.x - around.x, around.width - field.width]).toEqual([side, 2 * side]);
    }
    await description.click();
    const text = `Placeholder description ${Date.now()}`;
    await type(page, text);
    await saved(page);
    await expect(page.getByRole('dialog')).toBeVisible(); // the first Esc only ended the edit
    await expect(description).toHaveText(text);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden(); // the second one closes the Book info

    await page.reload();
    await hydrated(page);
    await info.click();
    await expect(description).toHaveText(text);
    // placeholder-one has a description in every Site language, as the real Books (the marker itself: the End card note's test)
    await expect(page.getByRole('dialog').getByText(en.Edit.missing.replace('{languages} ', ''))).toHaveCount(0);
  });

  test('a printed Title edited on the Book screen shows in the Book info and on its Book dot with no reload @release @edit', async ({
    page,
  }) => {
    await page.goto(one);
    await hydrated(page);
    const title = page.getByRole('heading', { level: 1 });
    const dot = page.getByRole('navigation', { name: en.Book.books }).getByRole('button').first();
    const text = `Книга ${Date.now() % 1000}`;
    await title.click();
    await type(page, text);
    await saved(page);
    await expect(dot).toHaveAccessibleName(text);
    await page.getByRole('button', { name: en.Book.info }).click();
    await expect(page.getByRole('dialog', { name: text })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await title.click();
    await type(page, 'Книга-заглушка'); // the seeded Title back
    await saved(page);
    await expect(dot).toHaveAccessibleName('Книга-заглушка');
  });

  test('Book info screenshots on the edit Book screen', { tag: ['@edit', '@screenshots'] }, async ({ page }) => {
    test.setTimeout(120_000); // ten Screens
    for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA']) {
      for (const [size, viewport] of [
        ['phone', { width: 390, height: 844 }],
        ['desktop', { width: 1280, height: 800 }],
      ] as const) {
        await page.setViewportSize(viewport);
        await page.goto(`/${locale}/edit/books/placeholder-one`);
        await hydrated(page);
        await page.locator('[data-slot=dialog-trigger]').click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1'); // its fade-in is over
        await page.screenshot({ path: `screenshots/book-info-edit-${locale}-${size}.png` });
      }
    }
  });

  test('the Translated title is edited in place without layout shift; arrow keys in it do not Switch @release @edit', async ({
    page,
  }) => {
    await page.goto(one);
    await hydrated(page);
    const translated = page.locator('.book-titles p').first();
    const before = await translated.boundingBox();
    await translated.click();
    await expect(translated).toBeFocused();
    expect(await translated.boundingBox()).toEqual(before);
    await page.keyboard.press('ArrowDown');
    const text = `Placeholder ${Date.now() % 1000}`;
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(text);
    expect(await translated.boundingBox()).toEqual(before); // one line before and after: the same box
    await page.keyboard.press('Escape');
    await saved(page);
    expect(page.url()).toMatch(/placeholder-one$/);

    await page.reload();
    await expect(translated).toHaveText(text);
  });

  test('the End card note is edited in place on the End card: "Saved", kept on reload; cleared, it shows the fallback and "en missing" @release @edit', async ({
    page,
  }) => {
    const toEnd = async () => {
      await visit(page, one);
      for (let n = 2; n <= endStep('placeholder-one'); n++)
        await page.getByRole('button', { name: en.Book.next }).click();
      await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
    };
    const note = page.locator('.end-card .editable');

    await toEnd();
    await note.click(); // a press on the note is the caret's, not a Turn back
    await expect(note).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
    const text = `Placeholder note ${Date.now()}`;
    await type(page, text);
    await saved(page);
    await toEnd();
    await expect(note).toHaveText(text);

    await note.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');
    await saved(page);
    await expect(note).toHaveText('');
    await expect(page.locator('.end-card .missing')).toHaveText(en.Edit.missing.replace('{languages}', 'en'));
    await expect(note).toHaveAttribute('data-fallback', /.+/);
    await note.click();
    await type(page, 'Each Book was drawn and written first, then printed as a hardcover.'); // the seeded note back
    await saved(page);
  });

  test("Switching stays in Edit mode: the next Book's edit screen, and an edit survives a Switch back @release @edit", async ({
    page,
  }) => {
    await page.goto(one);
    await hydrated(page);
    const description = page.getByRole('dialog').locator('[contenteditable]');
    const text = `Placeholder ${Date.now() % 1000}`;
    const translated = page.locator('.book-titles p').first();
    await translated.click();
    await type(page, text);
    await saved(page);

    const dots = page.getByRole('navigation', { name: en.Book.books }).getByRole('button');
    await dots.nth(1).click();
    await page.waitForURL('/en/edit/books/placeholder-two');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Кніга-заглушка');
    await expect(page.getByRole('heading', { level: 1 })).toHaveAttribute('contenteditable', 'plaintext-only');
    await page.getByRole('button', { name: en.Book.info }).click();
    await expect(description).toHaveAttribute('contenteditable', 'plaintext-only');
    await expect(description).toBeFocused(); // the Book info opens with the description focused, so the first Esc only blurs it
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    await dots.nth(0).click();
    await page.waitForURL(one);
    await expect(translated).toHaveText(text);
  });

  // Publish copies the whole Draft, so it starts with Discard: the tests above leave edits in it. It changes
  // placeholder-three's English description, which no other test reads, and publishes the seed text back at the end.
  test(
    'after Publish the public Book screen shows the new description',
    { tag: ['@release', '@edit', '@publish'] },
    async ({ page }) => {
      const three = '/en/edit/books/placeholder-three';
      const description = page.getByRole('dialog').locator('[contenteditable]');
      const publish = page.getByRole('button', { name: en.Edit.publish });

      await page.goto(three);
      await hydrated(page);
      if (await publish.isEnabled()) {
        await page.getByRole('button', { name: en.Edit.discard }).click();
        await page.getByRole('alertdialog').getByRole('button', { name: en.Edit.discard }).click();
        await expect(publish).toBeDisabled();
      }

      /** Publishes `lines` as the description, typed one per line; on the public Book info each is a paragraph (#297). */
      const publishDescription = async (lines: string[]) => {
        await page.goto(three);
        await hydrated(page);
        await page.getByRole('button', { name: en.Book.info }).click();
        await description.click();
        await type(page, lines.join('\n'));
        await saved(page);
        await page.keyboard.press('Escape'); // closes the Book info
        await publish.click();
        await expect(publish).toBeDisabled();
        await page.goto('/en/books/placeholder-three');
        await hydrated(page);
        await page.getByRole('button', { name: en.Book.info }).click();
        const paragraphs = lines.map((line) =>
          page.getByRole('dialog').getByRole('paragraph').filter({ hasText: line }),
        );
        for (const [i, p] of paragraphs.entries()) await expect(p).toHaveText(lines[i]!);
        return paragraphs;
      };

      // set like a printed page: no indent on the first paragraph, an indent on the next
      const [first, second] = await publishDescription([
        `Published placeholder ${Date.now()}.`,
        'Its second paragraph.',
      ]);
      await expect(first!).toHaveCSS('text-indent', '0px');
      expect(parseFloat(await second!.evaluate((p) => getComputedStyle(p).textIndent))).toBeGreaterThan(0);
      // the seed text back (features/books/scripts/placeholders.ts)
      await publishDescription([
        'A placeholder Book for development.',
        'Its description runs over several paragraphs, so the Book info can be checked the way a printed page is set: a straight left edge, no split words and an indent at the start of every paragraph but the first.',
        'None of this text belongs to a real Book; the real descriptions are written by the Owners in Edit mode.',
      ]);
    },
  );
});

test.describe('the edit bar’s account menu', () => {
  const account = (page: Page) => page.getByRole('button', { name: en.Edit.account });

  test('shows the signed-in email @release @edit', async ({ page }) => {
    await page.goto('/en/edit');
    await account(page).click();
    await expect(page.getByRole('menu')).toContainText(E2E_OWNER);
  });

  test('"View site" from an edit Book screen opens the same public Book screen, after a Switch too @release @edit', async ({
    page,
  }) => {
    await page.goto('/en/edit/books/placeholder-one');
    await hydrated(page);
    await account(page).click();
    await page.getByRole('menuitem', { name: en.Edit.viewSite }).click();
    await expect(page).toHaveURL(/\/en\/books\/placeholder-one$/);

    await page.goto('/en/edit/books/placeholder-one');
    await hydrated(page);
    await page.keyboard.press('ArrowDown'); // Switch to the next Book
    await expect(page).not.toHaveURL(/placeholder-one$/);
    const next = new URL(page.url()).pathname.replace('/edit', '');
    await account(page).click();
    await page.getByRole('menuitem', { name: en.Edit.viewSite }).click();
    await expect(page).toHaveURL(new RegExp(`${next}$`));
  });

  test('"Sign out" lands on the public home screen in the Site language, and the edit route then goes to sign-in @release @edit', async ({
    page,
  }) => {
    await page.goto('/be/edit');
    await page.getByRole('button', { name: be.Edit.account }).click();
    await page.getByRole('menuitem', { name: be.Edit.signOut }).click();
    await expect(page).toHaveURL(/\/be$/);
    expect((await page.context().cookies()).map((c) => c.name)).not.toContain('__Host-owner');
    // the redirect, not the sign-in route behind it: e2e has no Google client
    const res = await page.request.get('/be/edit', { maxRedirects: 0 });
    expect([res.status(), res.headers().location]).toEqual([307, '/be/sign-in']);
  });

  test('at 1280×800 the strip spans the window in one row, and nothing on its right moves while saving @release @edit', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const path of ['/en/edit', '/en/edit/books/placeholder-one']) {
      await page.goto(path);
      await hydrated(page);
      const bar = page.locator('.edit-bar');
      const box = (await bar.boundingBox())!;
      expect([box.x, box.y, box.width]).toEqual([0, 0, 1280]);
      await expectOneRow(bar);
      await page.screenshot({ path: `screenshots/edit-bar-${path.includes('books') ? 'book' : 'home'}-desktop.png` });
      expect(
        await bar.evaluate((el) => [
          getComputedStyle(el).backgroundColor,
          getComputedStyle(el).borderBottomWidth,
          getComputedStyle(el).boxShadow,
        ]),
      ).toEqual(['rgb(255, 216, 220)', '0px', 'none']);
      await expectButtonsInset(bar);
      const right = [
        bar.getByRole('button', { name: en.Edit.discard }),
        bar.getByRole('button', { name: en.Edit.publish }),
        bar.getByRole('button', { name: new RegExp(`^${en.LanguageSwitcher.label}`) }),
        account(page),
      ];
      // pinned to the right edge, the account menu last
      expect((await right[3]!.boundingBox())!.x + 44).toBeGreaterThan(1280 - 16);
      if (path === '/en/edit') {
        // the site title starts below the strip
        expect((await page.locator('h1.editable').boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height);
      }

      // the Server Action posts to the Screen's own URL: hold the save, so "Saving…" stays
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(`**${path}`, async (route) => {
        if (route.request().method() === 'POST') await held;
        await route.continue();
      });
      const boxes = () => Promise.all(right.map((button) => button.boundingBox()));
      const before = await boxes();
      const status = page.getByRole('status');
      await retype(page, page.locator('h1.editable'), `Placeholder title ${Date.now()}`);
      await expect(status).toHaveText(en.Edit.saving);
      expect(await boxes()).toEqual(before);
      release();
      await expect(status).toHaveText(en.Edit.saved);
      expect(await boxes()).toEqual(before);
      await page.unroute(`**${path}`);
    }
  });

  test('at 390×844 the strip is one row, the status is a dot and Discard is in the account menu @release @edit', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/en/edit', '/en/edit/books/placeholder-one']) {
      await page.goto(path);
      await hydrated(page);
      const bar = page.locator('.edit-bar');
      await expect(page.getByRole('button', { name: en.Edit.discard })).toBeHidden();
      await account(page).click();
      await expect(page.getByRole('menuitem', { name: en.Edit.discard })).toBeVisible();
      await page.keyboard.press('Escape');

      const editable = page.locator(path.includes('books') ? 'h1.editable' : 'p.editable');
      await editable.click();
      await page.keyboard.press('End');
      await page.keyboard.type('!');
      await page.keyboard.press('Escape');
      const status = page.getByRole('status');
      await expect(status).toHaveText(en.Edit.saved); // still read out
      const dot = await status.boundingBox();
      expect(dot!.width).toBeLessThan(16); // a dot, not the word
      await expect(bar.getByText(en.Edit.title)).toBeHidden();
      // one row: on the Book screen too, the back control and ⓘ share it, with no second line for the edit controls
      await expectOneRow(bar);
      const box = (await bar.boundingBox())!;
      expect([box.x, box.width]).toEqual([0, 390]);
      await expectButtonsInset(bar);
      // the field's dashed outline (0.25rem + 1 px outside it) stays at least 8 px under the strip
      const field = (await editable.boundingBox())!;
      expect(field.y - 5 - (box.y + box.height)).toBeGreaterThanOrEqual(8);
      await expect(page.getByRole('menu')).toBeHidden();
      await page.screenshot({ path: `screenshots/edit-bar-${path.includes('books') ? 'book' : 'home'}-phone.png` });

      // Discard from the account menu, behind the same confirm
      await account(page).click();
      await page.getByRole('menuitem', { name: en.Edit.discard }).click();
      await page
        .getByRole('alertdialog', { name: en.Edit.discardConfirm })
        .getByRole('button', { name: en.Edit.discard })
        .click();
      await expect(page.getByRole('button', { name: en.Edit.publish })).toBeDisabled();
    }
  });

  test('at 390×844 in Russian the strip is still one row: the language switcher shows the short code @release @edit', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [screen, path] of Object.entries({ home: '/ru/edit', book: '/ru/edit/books/placeholder-one' })) {
      await page.goto(path);
      await hydrated(page);
      const bar = page.locator('.edit-bar');
      const switcher = bar.getByRole('button', { name: `${ru.LanguageSwitcher.label}: Русский` });
      await expect(switcher).toHaveText(/^RU/, { useInnerText: true }); // the code shows, the name is still read out
      await page.screenshot({ path: `screenshots/edit-bar-${screen}-ru-phone.png` });
      await expectOneRow(bar);
      await expectButtonsInset(bar);
      const box = (await bar.boundingBox())!;
      expect([box.x, box.width]).toEqual([0, 390]);
    }
  });

  test(
    'screenshots of the open account menu: every Site language and the pseudo-language, phone and desktop',
    { tag: ['@edit', '@screenshots'] },
    async ({ page }) => {
      test.setTimeout(120_000); // 20 Screens
      const dictionaries = { ru, be, pl, en, 'en-XA': en };
      for (const locale of ['ru', 'be', 'pl', 'en', 'en-XA'] as const) {
        for (const [size, viewport] of Object.entries({
          phone: { width: 390, height: 844 },
          desktop: { width: 1280, height: 800 },
        })) {
          await page.setViewportSize(viewport);
          for (const [screen, path] of Object.entries({
            home: `/${locale}/edit`,
            book: `/${locale}/edit/books/placeholder-one`,
          })) {
            await page.goto(path);
            await hydrated(page);
            await page.locator('.edit-bar [aria-haspopup="menu"]:has(.avatar)').click();
            await expect(page.getByRole('menu')).toContainText(E2E_OWNER);
            if (locale !== 'en-XA')
              await expect(page.getByRole('menuitem', { name: dictionaries[locale].Edit.signOut })).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
            await expect(page.locator('.shelf[data-rise]')).toHaveCount(0); // the Covers are up
            // the menu's own fade-in is over: not every animation, as the Shelf's rehearsal cuts its own short (#384)
            await expect(page.getByRole('menu')).toHaveCSS('opacity', '1');
            await page.screenshot({ path: `screenshots/account-${screen}-${locale}-${size}.png` });
          }
        }
      }
    },
  );
});

test.describe('neighbouring fields (#260)', () => {
  test.use({ reducedMotion: 'reduce' });

  /** The fields in `scope` that are closer than 8 px to a neighbour, so their outlines (0.25rem outside) would touch. */
  const crowded = (page: Page, scope: string) =>
    page
      .locator(scope)
      .first()
      .evaluate((root) => {
        const boxes = [...root.querySelectorAll('.editable')].map(
          (el) => [el.className, el.getBoundingClientRect()] as const,
        );
        const close: string[] = [];
        for (const [i, [, a]] of boxes.entries())
          for (const [, b] of boxes.slice(i + 1)) {
            const gap = Math.max(
              Math.max(a.left, b.left) - Math.min(a.right, b.right),
              Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom),
            );
            if (gap < 8) close.push(`${Math.round(gap * 10) / 10} px: ${a.top}–${a.bottom} / ${b.top}–${b.bottom}`);
          }
        return close;
      });

  /** The boxes of the fields in `scope`, to check that a hovered or focused field moves nothing. */
  const boxes = (page: Page, scope: string) =>
    page
      .locator(`${scope} .editable`)
      .evaluateAll((els) => els.map((el) => JSON.stringify(el.getBoundingClientRect())));

  for (const [size, viewport] of Object.entries({
    phone: { width: 390, height: 844 },
    desktop: { width: 1280, height: 800 },
  })) {
    test(`at ${size} size no two neighbouring fields are closer than 8 px, in every edit form, and focus moves nothing @release @edit`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      const check = async (scope: string, name: string) => {
        const fields = page.locator(`${scope} .editable`);
        const before = await boxes(page, scope);
        expect(before.length).toBeGreaterThan(0);
        expect.soft(await crowded(page, scope), name).toEqual([]);
        await fields.first().hover();
        await page.screenshot({ path: `screenshots/edit-fields-${name}-${size}.png` });
        for (const field of await fields.all()) {
          await field.focus();
          expect(await boxes(page, scope), `${name}: focus moves nothing`).toEqual(before);
        }
        await page.locator(':focus').blur();
      };

      await page.goto('/en/edit');
      await hydrated(page);
      await check('main', 'home');
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height);

      await page.goto('/en/edit/books/placeholder-one');
      await hydrated(page);
      await check('.book-titles', 'titles');
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height);

      await page.getByRole('button', { name: en.Book.info }).click();
      await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
      await check('[role=dialog]', 'book-info');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();

      await expect(counter(page)).toContainText('1 /');
      // to the End card
      const next = page.getByRole('button', { name: en.Book.next });
      const view = size === 'phone' ? 'page' : 'spread';
      for (let n = 2; n <= endStep('placeholder-one', view); n++) await next.click(); // the Back cover comes after it
      await expect(page.locator('.end-card')).toHaveAttribute('aria-hidden', 'false');
      await check('.end-card', 'end-card');
    });
  }
});

// #294's before/after: the home screen right after a Discard, at both sizes (on a phone Discard is in the account menu)
for (const [size, viewport] of Object.entries({
  phone: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
})) {
  test(`after a Discard screenshot: ${size}`, { tag: ['@edit', '@screenshots'] }, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/en');
    const published = (await page.locator('main > p').textContent())!;
    await page.goto('/en/edit');
    await hydrated(page);
    const intro = page.locator('p.editable');
    await intro.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(`Discarded placeholder ${Date.now()}`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('status')).toHaveText(en.Edit.saved);
    if (size === 'phone') {
      await page.getByRole('button', { name: en.Edit.account }).click();
      await page.getByRole('menuitem', { name: en.Edit.discard }).click();
    } else await page.getByRole('button', { name: en.Edit.discard }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: en.Edit.discard }).click();
    await expect(intro).toHaveText(published);
    await expect(page.getByRole('alertdialog')).toBeHidden();
    await page.screenshot({ path: `screenshots/discard-${size}.png` });
  });
}
