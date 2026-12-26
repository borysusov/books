import { hydrated } from './hydrated';
import { stepAt } from './stored';
import { expect, test, type Page } from './test';
import { counter } from './book';

// The first press on a Book, with nothing cached and its Pages still on their way (#425): the zoom and the Cover Turn are
// one motion, so no closed Book stands still between them. Checked by order: the zoom starts once the Pages are in.
const one = { slug: 'placeholder-one', title: 'Книга-заглушка' };
/** Longer than a press is held for the Shelf's own rise (`HOLD`, shelf-order.ts): one that comes later must wait too. */
const LONG_AFTER_RISE = 2500;

test.use({ reducedMotion: 'no-preference' });

/** In ms since the page's start: when the Cover was lifted, and when the zoom began and ended. */
type Seen = { lifted?: number; zoom?: number; end?: number };
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen);

/** Opens the Shelf with every Page picture (the Covers are AVIF there, the Pages WebP) held until `release`. */
async function shelf(page: Page) {
  let release!: () => void;
  const line = new Promise<void>((done) => (release = done));
  const asked: string[] = [];
  await page.exposeFunction('coverLifted', () => release());
  await page.addInitScript(() => {
    const w = window as unknown as { seen: Seen; coverLifted(): void };
    w.seen = {};
    new MutationObserver(() => {
      if (w.seen.lifted || !document.querySelector('.shelf [data-held]')) return;
      w.seen.lifted = performance.now();
      w.coverLifted();
    }).observe(document, { subtree: true, attributeFilter: ['data-held'] });
    const start = Document.prototype.startViewTransition;
    Document.prototype.startViewTransition = function (this: Document, arg: Parameters<typeof start>[0]) {
      const t = start.call(this, arg);
      if (!('rehearsal' in document.documentElement.dataset) && !w.seen.zoom) {
        w.seen.zoom = performance.now();
        void t.finished.then(() => (w.seen.end = performance.now()));
      }
      return t;
    };
  });
  await page.route(/\/books\/placeholder-\w+\/.*\.webp$/, async (route) => {
    asked.push(new URL(route.request().url()).pathname);
    await line;
    await route.continue().catch(() => {}); // the page may be gone by then
  });
  await page.goto('/en');
  await hydrated(page);
  await expect(page.locator('.shelf')).not.toHaveAttribute('data-rise');
  await expect.poll(() => asked.length).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(LONG_AFTER_RISE);
}
const press = (page: Page) => page.getByRole('link', { name: one.title }).click({ noWaitAfter: true });

test('a press before a Book’s first Pages are in lifts its Cover, and the zoom starts once they are (#425) @unit', async ({
  page,
}) => {
  await shelf(page); // they come as the Cover lifts
  await press(page);
  await expect(counter(page)).toContainText(stepAt(2, one.slug), { timeout: 20_000 });
  const { lifted, zoom, end } = await seen(page);
  expect(lifted).toBeLessThan(zoom!);
  // the Cover and the first two Pages, all in before the zoom: the Cover Turn has nothing left to wait for
  const pictures = await page.evaluate(
    (slug) =>
      (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
        .filter((e) => e.name.includes(`/${slug}/`) && e.name.endsWith('.webp'))
        .map((e) => ({ path: new URL(e.name).pathname, asked: e.startTime, came: e.responseEnd })),
    one.slug,
  );
  // asked for on the Shelf: the Book screen asks for the closed Book's own copy as the zoom starts
  const before = pictures.filter((p) => p.asked < lifted!);
  expect(before.filter((p) => p.came > zoom!)).toEqual([]);
  expect(before).toHaveLength(3);
  // and the viewer has them from the Shelf: Safari would ask for them again, and the Book stand closed meanwhile. (The
  // still image under the canvas asks for its own once the Cover Turns, which waits for nothing)
  const again = pictures.filter((p) => p.asked >= lifted! && p.asked < end! && before.some((b) => b.path === p.path));
  expect(again).toEqual([]);
});

test('a press opens the Book all the same when its Pages do not come (#425) @unit', async ({ page }) => {
  await shelf(page);
  await page.evaluate(() => ((window as unknown as { coverLifted(): void }).coverLifted = () => {}));
  await press(page);
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  await expect.poll(async () => (await seen(page)).zoom).toBeDefined();
  const { lifted, zoom } = await seen(page);
  expect(lifted).toBeLessThan(zoom!);
});
