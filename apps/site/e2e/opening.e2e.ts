import { expect, test, type Page } from '@playwright/test';
import en from '../messages/en.json' with { type: 'json' };
import { hydrated } from './hydrated';

// The placeholder Books from `features/books/scripts/seed.ts`, in Shelf order: placeholder-one (Cover + 2 Pages), placeholder-two.
const one = { slug: 'placeholder-one', title: 'Книга-заглушка' };
const two = { slug: 'placeholder-two', title: 'Кніга-заглушка' };

// `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
const counter = (page: Page) => page.locator('.book-counter:visible');

type Run = { groups: { name: string; from: string | undefined; to: string | undefined }[]; finished: boolean };

/** Records every View Transition the page starts: its groups (with their first and last width) once it is ready. */
const recordTransitions = (page: Page) =>
  page.addInitScript(() => {
    const runs: Run[] = ((window as unknown as { runs: Run[] }).runs = []);
    const start = Document.prototype.startViewTransition;
    if (!start) return;
    Document.prototype.startViewTransition = function (this: Document, arg: Parameters<typeof start>[0]) {
      const t = start.call(this, arg);
      const run: Run = { groups: [], finished: false };
      runs.push(run);
      void t.ready.then(() => {
        for (const a of document.getAnimations()) {
          const effect = a.effect as KeyframeEffect;
          const name = effect.pseudoElement?.match(/^::view-transition-group\((.+)\)$/)?.[1];
          const frames = effect.getKeyframes();
          if (name) run.groups.push({ name, from: frames[0]?.width as string, to: frames.at(-1)?.width as string });
        }
      });
      void t.finished.finally(() => (run.finished = true));
      return t;
    };
  });
const runs = (page: Page) => page.evaluate(() => (window as unknown as { runs: Run[] }).runs);
/** The View Transition that `act` starts, once it is over (not one an earlier step started). */
const transition = async (page: Page, act: () => Promise<void>) => {
  const n = (await runs(page)).length;
  await act();
  await expect.poll(async () => (await runs(page))[n]?.finished).toBe(true);
  return (await runs(page))[n]!;
};
const open = (page: Page, title: string) => transition(page, () => page.getByRole('link', { name: title }).click());

const shelfCover = (page: Page, title: string) => page.getByRole('link', { name: title }).locator('picture');

test('tapping a Cover grows it into the closed Book; the Book waits on the Cover', { tag: '@smoke' }, async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  const thumb = (await shelfCover(page, one.title).boundingBox())!;
  const run = await open(page, one.title);
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  const morph = run.groups.find((g) => g.name === `cover-${one.slug}`);
  // from the Shelf thumbnail's width to the closed Book's Cover, which is larger
  expect(parseFloat(morph!.from!)).toBeCloseTo(thumb.width, 0);
  const closed = (await page.locator('.book-closed picture:visible').boundingBox())!;
  expect(parseFloat(morph!.to!)).toBeCloseTo(closed.width, 0);
  expect(closed.width).toBeGreaterThan(thumb.width);
  // the Cover fills its Board as the curl draws it: cropped, not stretched (#154)
  await expect(page.locator('.book-closed img:visible')).toHaveCSS('object-fit', 'cover');
  // no automatic first Turn: once the transition is over, the Book is still on its Cover
  await expect(counter(page)).toHaveText(/^1 \/ 3/);
});

test('a direct visit to a Book URL has no Opening', async ({ page }) => {
  await recordTransitions(page);
  await page.goto(`/en/books/${one.slug}`);
  await expect(counter(page)).toHaveText(/^1 \/ 3/);
  expect(await runs(page)).toEqual([]);
  await expect(page.locator('.book-closed')).toHaveCount(0); // and no Cover copy but the curl's
});

const back = (page: Page) => transition(page, () => page.getByRole('link', { name: en.Book.back }).locator('visible=true').click());

test('going back shrinks the closed Book into its thumbnail, the current one after a Switch', async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  await open(page, one.title);
  await expect(counter(page)).toHaveText(/^1 \/ 3/);
  await page.keyboard.press('ArrowDown'); // Switch to the next Book
  await expect(page.getByRole('heading', { level: 1, name: two.title }).locator('visible=true')).toBeVisible();
  await expect(page.locator('.cube')).toHaveCount(0); // settled, and the viewer has the new Book's pages in
  const run = await back(page);
  await expect(page).toHaveURL('/en');
  const morph = run.groups.find((g) => g.name === `cover-${two.slug}`);
  expect(parseFloat(morph!.to!)).toBeCloseTo((await shelfCover(page, two.title).boundingBox())!.width, 0);
  expect(run.groups.map((g) => g.name)).not.toContain(`cover-${one.slug}`);
});

test('a Book screen Next kept from an earlier visit runs the Opening again', async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  await open(page, one.title);
  await expect(counter(page)).toHaveText(/^1 \/ 3/);
  await back(page);
  const again = await open(page, one.title);
  expect(again.groups.map((g) => g.name)).toContain(`cover-${one.slug}`);
  await expect(counter(page)).toHaveText(/^1 \/ 3/);
});

test('reduced motion: the Shelf and the closed Book crossfade, nothing grows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  const names = (await open(page, one.title)).groups.map((g) => g.name);
  expect(names).toContain('root');
  expect(names.filter((n) => n.startsWith('cover-'))).toEqual([]);
  await expect(counter(page)).toHaveText(/^1 \/ 3/);
});

test('without View Transitions support a Cover is plain navigation', async ({ page }) => {
  await page.addInitScript(() => delete (Document.prototype as Partial<Document>).startViewTransition);
  await page.goto('/en');
  await hydrated(page);
  await page.getByRole('link', { name: one.title }).click();
  await page.waitForURL(`/en/books/${one.slug}`);
  await expect(counter(page)).toHaveText(/^1 \/ 3/);
  await expect(page.locator('.book-closed picture:visible')).toBeVisible(); // the closed Book, under the curl
});
