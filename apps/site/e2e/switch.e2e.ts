import { expect, test, type Page } from '@playwright/test';
import en from '../messages/en.json' with { type: 'json' };
import { E2E_CONTACT } from '../playwright.config';
import { endonyms } from '../src/i18n/routing';

// The placeholder Books from `features/books/scripts/seed.ts`, in Shelf order:
// placeholder-one: `single`, Cover + 2 Pages; placeholder-two: `spread`, Cover + 4 Pages; placeholder-three: `single`, Cover + 3 Pages.
const titles = ['Книга-заглушка', 'Кніга-заглушка', 'Ещё одна заглушка'];
const one = '/en/books/placeholder-one';
// Switches and Turns are instant (reduced motion) unless a test is about the animation: CI renders WebGL in software.
test.use({ reducedMotion: 'reduce' });

// `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
const counter = (page: Page) => page.locator('.book-counter:visible');
const dots = (page: Page) => page.getByRole('navigation', { name: en.Book.books }).getByRole('button');
const heading = (page: Page) => page.getByRole('heading', { level: 1 }).locator('visible=true');

const open = async (page: Page, path: string) => {
  await page.goto(path);
  await expect(counter(page)).toContainText('1 /'); // the viewer reports once its pages are in
};

/** Every animation frame for `ms`, the cube's turn (in quarter turns), or null while there is no cube. */
const sampleTurn = (page: Page, ms: number) =>
  page.evaluate(
    (ms) =>
      new Promise<(number | null)[]>((done) => {
        const turns: (number | null)[] = [];
        const t0 = performance.now();
        const frame = () => {
          const cube = document.querySelector<HTMLElement>('.cube');
          turns.push(cube ? Number(cube.style.getPropertyValue('--turn')) : null);
          if (performance.now() - t0 < ms) requestAnimationFrame(frame);
          else done(turns);
        };
        frame();
      }),
    ms,
  );

test('Book dots: one button per Book in Shelf order, named with its Title, at least 44×44; a tap Switches to it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, one);
  await expect(dots(page)).toHaveText(['', '', '']);
  for (const [i, dot] of (await dots(page).all()).entries()) {
    await expect(dot).toHaveAccessibleName(titles[i]!);
    await expect(dot).toHaveAttribute('aria-current', i === 0 ? 'true' : 'false');
    const box = (await dot.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  await dots(page).nth(2).click();
  await expect(page).toHaveURL('/en/books/placeholder-three');
  await expect(heading(page)).toHaveText(titles[2]!);
  await expect(page).toHaveTitle(titles[2]!);
  await expect(counter(page)).toContainText('1 / 4');
  await expect(dots(page).nth(2)).toHaveAttribute('aria-current', 'true');
  await expect(dots(page).nth(0)).toHaveAttribute('aria-current', 'false');
});

test('↓/↑ Switch to the next and previous Book, with no wrap-around', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL(one);
  for (const slug of ['placeholder-two', 'placeholder-three', 'placeholder-three']) {
    await page.keyboard.press('ArrowDown');
    await expect(page).toHaveURL(`/en/books/${slug}`);
  }
  await expect(counter(page)).toContainText('1 / 4');
  await page.keyboard.press('ArrowUp');
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await expect(heading(page)).toHaveText(titles[1]!);
  await expect(counter(page)).toContainText('1 / 3'); // a Spread on desktop
});

test('the new Title is announced', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowDown');
  const titleRows = page.locator('.book-titles');
  await expect(titleRows).toHaveAttribute('aria-live', 'polite');
  await expect(titleRows.getByRole('heading')).toHaveText(titles[1]!);
  await expect(titleRows.getByRole('heading')).toHaveAttribute('lang', 'be');
  await expect(titleRows).toContainText('Placeholder Book 2');
  await expect(titleRows).toContainText('In Belarusian');
});

test('a Switch replaces the history entry: Back returns to the home screen; the language switcher keeps the new Book', async ({ page }) => {
  await page.goto('/en');
  await page.getByRole('link', { name: titles[0] }).click();
  await expect(counter(page)).toContainText('1 /');
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await page.getByRole('button', { name: /: / }).click();
  await page.getByRole('menuitem', { name: endonyms.pl, exact: true }).click();
  await expect(page).toHaveURL('/pl/books/placeholder-two');
  await expect(heading(page)).toHaveText(titles[1]!);
  await page.goBack();
  await expect(page).toHaveURL('/en/books/placeholder-two'); // the language change is a navigation of its own
  await expect(heading(page)).toHaveText(titles[1]!);
  await expect(counter(page)).toContainText('1 / 3');
  await page.goBack();
  await expect(page).toHaveURL('/en');
});

test('each Book reopens on its Page for this tab; a fresh visit starts at the Cover', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText('2 / 3');
  await page.keyboard.press('ArrowDown');
  await expect(counter(page)).toContainText('1 / 3');
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText('2 / 3');
  await page.keyboard.press('ArrowUp');
  await expect(heading(page)).toHaveText(titles[0]!);
  await expect(counter(page)).toContainText('2 / 3');
  await page.keyboard.press('ArrowDown');
  await expect(heading(page)).toHaveText(titles[1]!);
  await expect(counter(page)).toContainText('2 / 3');
  await open(page, one);
});

test('the Cover and first Page of the neighbouring Books prefetch; the rest of a Book loads after the Switch', async ({ page }) => {
  const requested = new Map<string, Set<string>>();
  page.on('request', (r) => {
    const slug = new URL(r.url()).pathname.match(/^\/books\/([^/]+)\//)?.[1];
    if (slug) requested.set(slug, (requested.get(slug) ?? new Set()).add(r.url()));
  });
  const count = (slug: string) => requested.get(slug)?.size ?? 0;
  await open(page, one);
  await expect.poll(() => count('placeholder-two')).toBe(2);
  await page.waitForTimeout(500);
  expect(count('placeholder-two')).toBe(2);
  expect(count('placeholder-three')).toBe(0); // not a neighbour
  await page.keyboard.press('ArrowDown');
  await expect(counter(page)).toContainText('1 / 3');
  expect(count('placeholder-two')).toBe(5); // Cover + 4 Pages
  await expect.poll(() => count('placeholder-three')).toBe(2); // the new neighbour
});

test('the Switch is a cube of static faces: the canvas hides, the faces show blur placeholders, the incoming face is the remembered Page', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText('2 / 3', { timeout: 20_000 });
  const canvas = page.locator('.book-view canvas');
  const turns = sampleTurn(page, 1500);
  await page.keyboard.press('ArrowDown');
  const cube = page.locator('.cube');
  await expect(cube).toBeVisible();
  await expect(canvas).toBeHidden();
  const outgoing = await cube.locator('[data-face=from] img').getAttribute('src');
  for (const img of await cube.locator('img').all()) await expect(img).toHaveCSS('background-image', /^url\("data:image\/webp;base64,/);
  // the cube turned through the in-between angles and came to rest a quarter turn on
  const seen = (await turns).filter((t) => t !== null);
  expect(seen.some((t) => t > 0.05 && t < 0.95)).toBe(true);
  await expect(cube).toBeHidden({ timeout: 20_000 });
  await expect(canvas).toBeVisible();
  await expect(counter(page)).toContainText('1 / 3');

  await page.keyboard.press('ArrowUp');
  await expect(cube.locator('[data-face=to] img')).toHaveAttribute('src', outgoing!);
  await expect(counter(page)).toContainText('2 / 3', { timeout: 20_000 });
});

test('at the first and last Book the cube bounces back and nothing Switches', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  const turns = sampleTurn(page, 1500);
  await page.keyboard.press('ArrowUp');
  const seen = (await turns).filter((t) => t !== null);
  expect(Math.min(...seen)).toBeLessThan(-0.02); // ↑ swings towards the (missing) previous Book
  expect(Math.min(...seen)).toBeGreaterThan(-0.3);
  await expect(page.locator('.cube')).toBeHidden();
  await expect(page).toHaveURL(one);
});

test('reduced motion: a Switch is an instant change', async ({ page }) => {
  await open(page, one);
  const turns = sampleTurn(page, 1000);
  await page.keyboard.press('ArrowDown');
  expect((await turns).filter((t) => t !== null && t !== 0 && t !== 1)).toEqual([]);
  await expect(page).toHaveURL('/en/books/placeholder-two');
});

test('during a Switch the Turn keys and buttons wait: the hidden Book does not Turn', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.cube')).toBeVisible();
  await expect(page.getByRole('button', { name: en.Book.next })).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.cube')).toBeHidden({ timeout: 20_000 });
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.cube')).toBeHidden({ timeout: 20_000 });
  await expect(heading(page)).toHaveText(titles[0]!);
  await expect(counter(page)).toContainText('1 / 3');
});

test('after a Switch the End card e-mail names the new Book', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(counter(page)).toContainText('1 / 4');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  const subject = encodeURIComponent(en.Book.contactSubject.replace('{title}', titles[2]!));
  await expect(page.getByRole('link', { name: en.Book.contact })).toHaveAttribute('href', `mailto:${E2E_CONTACT}?subject=${subject}`);
});
