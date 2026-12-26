import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import { counter } from './book';
import { landed } from './cube';
import { hydrated } from './hydrated';
import { stepAt, endStep } from './stored';

// The placeholder Books from `features/books/scripts/seed.ts`, in Shelf order, in the real Books' shapes (#272): each a
// Cover and its Preview, all Spreads.
const one = { slug: 'placeholder-one', title: 'Книга-заглушка' };
const two = { slug: 'placeholder-two', title: 'Кніга-заглушка' };

type Run = {
  groups: { name: string; from: string | undefined; to: string | undefined }[];
  finished: boolean;
  startedAt: number;
  finishedAt?: number;
  closedW?: number;
  closed?: { w: number; h: number; radius: string };
};

/** Records every View Transition a Visitor sees: its groups (with their first and last width) once it is ready. */
const recordTransitions = (page: Page) =>
  page.addInitScript(() => {
    const runs: Run[] = ((window as unknown as { runs: Run[] }).runs = []);
    const start = Document.prototype.startViewTransition;
    if (!start) return;
    Document.prototype.startViewTransition = function (this: Document, arg: Parameters<typeof start>[0]) {
      const t = start.call(this, arg);
      if ('rehearsal' in document.documentElement.dataset) return t; // the Shelf's own, unseen (rehearsal.ts, #384)
      const run: Run = { groups: [], finished: false, startedAt: performance.now() };
      runs.push(run);
      void t.ready.then(() => {
        for (const a of document.getAnimations()) {
          const effect = a.effect as KeyframeEffect;
          const name = effect.pseudoElement?.match(/^::view-transition-group\((.+)\)$/)?.[1];
          const frames = effect.getKeyframes();
          if (name) run.groups.push({ name, from: frames[0]?.width as string, to: frames.at(-1)?.width as string });
        }
      });
      // the closed Book as the Opening lands, before the Cover Turns by itself (#161), which it does at once (#209)
      const closed = () => {
        const e = [...document.querySelectorAll('.book-closed picture')].find((e) => e.checkVisibility());
        const r = e?.getBoundingClientRect();
        return r && { w: r.width, h: r.height, radius: getComputedStyle(e!).borderTopRightRadius };
      };
      void t.finished.finally(() =>
        Object.assign(run, { finished: true, finishedAt: performance.now(), closedW: closed()?.w, closed: closed() }),
      );
      return t;
    };
  });
const runs = (page: Page) => page.evaluate(() => (window as unknown as { runs: Run[] }).runs);
/** The View Transition that `act` starts, once it is over (not one an earlier step started). */
const transition = async (page: Page, act: () => Promise<void>) => {
  const n = (await runs(page)).length;
  await act();
  await expect.poll(async () => (await runs(page))[n]?.finished, { timeout: 20_000 }).toBe(true); // slow in CI's software drawing
  return (await runs(page))[n]!;
};
const tapCover = (page: Page, title: string) => transition(page, () => page.getByRole('link', { name: title }).click());

const shelfCover = (page: Page, title: string) => page.getByRole('link', { name: title }).locator('picture');
const next = (page: Page) => page.getByRole('button', { name: en.Book.next }).locator('visible=true');

test('tapping a Cover grows it into the closed Book, then the Cover Turns once by itself (#161) @keep', async ({
  page,
}) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  const thumb = (await shelfCover(page, one.title).boundingBox())!;
  const run = await tapCover(page, one.title);
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  const morph = run.groups.find((g) => g.name === `cover-${one.slug}`);
  // from the Shelf thumbnail's width to the closed Book's Cover, which is larger
  expect(parseFloat(morph!.from!)).toBeCloseTo(thumb.width, 0);
  expect(parseFloat(morph!.to!)).toBeCloseTo(run.closedW!, 0);
  expect(run.closedW!).toBeGreaterThan(thumb.width);
  // the same object as on the Shelf: the whole image, its shape kept, with rounded hardcover corners (#198)
  expect(run.closed!.w / run.closed!.h).toBeCloseTo(thumb.width / thumb.height, 2);
  expect(run.closed!.radius).toBe('6px');
  // once the transition is over, the Cover Turns once by itself onto the first Page
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
});

test('a tap before the Shelf has hydrated is held, then plays the Opening, never reloading the page (#384) @release', async ({
  page,
}) => {
  await recordTransitions(page);
  // the site's code held back, as on a slow first visit: the Shelf shows from its HTML, its links not yet React's
  let release!: () => void;
  const code = new Promise<void>((done) => (release = done));
  await page.route(/\/_next\/static\/chunks\/.+\.js$/, async (route) => {
    await code;
    await route.continue();
  });
  await page.goto('/en', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => ((window as unknown as { kept?: boolean }).kept = true));
  const link = page.getByRole('link', { name: one.title });
  await link.click({ noWaitAfter: true });
  // held, the Cover lifted: not followed as a plain link
  await expect(page.locator('.shelf li', { has: link })).toHaveAttribute('data-held', '');
  await expect(page).toHaveURL('/en');
  release();
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  // the Opening, in the same document
  await expect.poll(async () => (await runs(page)).at(-1)?.finished, { timeout: 15_000 }).toBe(true);
  expect((await runs(page)).at(-1)!.groups.map((g) => g.name)).toContain(`cover-${one.slug}`);
  expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
});

test('a direct visit to a Book URL has no Opening @unit', async ({ page }) => {
  await recordTransitions(page);
  await page.goto(`/en/books/${one.slug}`);
  await expect(counter(page)).toContainText(stepAt(1, one.slug));
  expect(await runs(page)).toEqual([]);
  await expect(page.locator('.book-closed')).toHaveCount(0); // and no Cover copy but the curl's
});

const back = (page: Page) =>
  transition(page, () => page.getByRole('link', { name: en.Book.back }).locator('visible=true').click());

test('going back shrinks the closed Book into its thumbnail, the current one after a Switch @keep', async ({
  page,
}) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  await tapCover(page, one.title);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  await page.keyboard.press('ArrowDown'); // Switch to the next Book
  await expect(page.getByRole('heading', { level: 1, name: two.title }).locator('visible=true')).toBeVisible();
  await landed(page); // settled, and the viewer has the new Book's pages in
  await expect(counter(page)).toHaveText(/^1 \//); // never opened: on its Cover, also from an open Book (#426)
  const run = await back(page);
  await expect(page).toHaveURL('/en');
  const morph = run.groups.find((g) => g.name === `cover-${two.slug}`);
  expect(parseFloat(morph!.to!)).toBeCloseTo((await shelfCover(page, two.title).boundingBox())!.width, 0);
  expect(run.groups.map((g) => g.name)).not.toContain(`cover-${one.slug}`);
});

test('reduced motion: the Shelf and the closed Book crossfade, nothing grows, and the Book lands on the first Page @release', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  const names = (await tapCover(page, one.title)).groups.map((g) => g.name);
  expect(names).toContain('root');
  expect(names.filter((n) => n.startsWith('cover-'))).toEqual([]);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
});

test('without View Transitions support a Cover is plain navigation @release', async ({ page }) => {
  await page.addInitScript(() => delete (Document.prototype as Partial<Document>).startViewTransition);
  await page.goto('/en');
  await hydrated(page);
  await page.getByRole('link', { name: one.title }).click();
  await page.waitForURL(`/en/books/${one.slug}`);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
});

test('a Book opened in the middle of the Shelf’s rehearsal opens as ever, and the rehearsal leaves nothing behind (#384) @release', async ({
  page,
}) => {
  await recordTransitions(page);
  // the moment it starts, the links open Books, as for a tap let go after the longest wait
  await page.addInitScript(() => {
    const w = window as unknown as { left?: string[] };
    new MutationObserver(() => {
      if (w.left || !('rehearsal' in document.documentElement.dataset)) return;
      const covers = [...document.querySelectorAll<HTMLElement>('.shelf picture')];
      w.left = [];
      requestAnimationFrame(() => {
        window.__shelf!.live = true;
        covers[0]!.closest('a')!.click();
        w.left = covers.map((c) => c.style.cssText.replace(/--blur:.*?\);?/, '').trim());
        w.left.push(String('rehearsal' in document.documentElement.dataset));
      });
    }).observe(document, { subtree: true, attributeFilter: ['data-rehearsal'] });
  });
  await page.goto('/en');
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  const left = await page.evaluate(() => (window as unknown as { left: string[] }).left);
  expect(left).toEqual(['', '', '', 'false']);
  const [run] = await runs(page);
  expect(run!.groups.map((g) => g.name)).toContain(`cover-${one.slug}`);
});

/** Holds the Covers' rise where it is, so a Book info or a menu opens in the middle of it, until `letRise`. */
const holdRise = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { rise?: Animation[]; rehearsed: boolean[]; curl?: boolean };
    addEventListener('animationstart', (e) => {
      if (e.animationName !== 'shelf-rise') return;
      w.rise ??= document.getAnimations().filter((a) => (a as CSSAnimation).animationName === 'shelf-rise');
      w.rise.forEach((a) => a.pause());
    });
    // each rehearsal: did it start under a popup?
    w.rehearsed = [];
    new MutationObserver(() => {
      if ('rehearsal' in document.documentElement.dataset)
        w.rehearsed.push(!!document.querySelector('[role=dialog], [role=menu]'));
    }).observe(document, { subtree: true, attributeFilter: ['data-rehearsal'] });
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: Parameters<typeof get>) {
      if (String(a[0]).startsWith('webgl')) w.curl = true;
      return get.apply(this, a);
    } as typeof get;
  });
const letRise = (page: Page) =>
  page.evaluate(() => (window as unknown as { rise: Animation[] }).rise.forEach((a) => a.finish()));
/** The curl is made, which comes after the rehearsal unless that waits for a popup. */
const curlMade = (page: Page) => page.waitForFunction(() => (window as unknown as { curl?: boolean }).curl);
const rehearsed = (page: Page) => page.evaluate(() => (window as unknown as { rehearsed: boolean[] }).rehearsed);

for (const [what, role, press] of [
  ['a Book info', 'dialog', (page: Page) => page.getByRole('button', { name: en.Book.info }).first()],
  ['the language menu', 'menu', (page: Page) => page.getByRole('button', { name: en.LanguageSwitcher.label })],
] as const)
  test(`${what} opened while the Covers rise is never under them: the rehearsal waits until it is closed (#413) @release`, async ({
    page,
  }) => {
    await holdRise(page);
    await page.goto('/en');
    await hydrated(page);
    await press(page).click();
    await expect(page.getByRole(role)).toBeVisible();
    await letRise(page);
    await curlMade(page);
    expect(await rehearsed(page)).toEqual([]);
    await page.keyboard.press('Escape');
    // once, with nothing over the Shelf
    await expect.poll(() => rehearsed(page)).toEqual([false]);
  });

test('a Book opened as its info closes, before the rehearsal has run, opens as ever (#413) @release', async ({
  page,
}) => {
  await recordTransitions(page);
  await holdRise(page);
  await page.goto('/en');
  await hydrated(page);
  await page.getByRole('button', { name: en.Book.info }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  // tapped as the info leaves the page, before which it takes the taps itself: this watch comes before the rehearsal's
  await page.evaluate((title) => {
    const info = document.querySelector('[role=dialog]')!;
    const watch = new MutationObserver(() => {
      if (info.isConnected) return;
      watch.disconnect();
      document.querySelector<HTMLElement>(`.shelf a[aria-label="${title}"]`)!.click();
    });
    watch.observe(document.body, { childList: true, subtree: true });
  }, one.title);
  await letRise(page);
  await curlMade(page);
  // past the longest wait a tap has from the rise (`HOLD`), as for a Visitor who has read the info
  await page.evaluate(() => new Promise((done) => setTimeout(done, 1500)));
  const run = await transition(page, () => page.keyboard.press('Escape'));
  expect(run.groups.map((g) => g.name)).toContain(`cover-${one.slug}`);
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  // one Opening, and nothing of the rehearsal left
  expect(await runs(page)).toHaveLength(1);
  await expect(page.locator('html[data-rehearsal]')).toHaveCount(0);
  expect(await page.locator('[style*="rehearsal-"]').count()).toBe(0);
});

test('the reverse Opening plays from a later Page and the End card; the Shelf always reopens at the Cover, which Turns (#157, #195) @release', async ({
  page,
}) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  const grows = (run: Run) => run.groups.find((g) => g.name === `cover-${one.slug}`);
  await tapCover(page, one.title);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  await next(page).click();
  await expect(counter(page)).toContainText(stepAt(3, one.slug));
  // from a later Page: going back shrinks the Book into its thumbnail
  let run = await back(page);
  expect(parseFloat(grows(run)!.to!)).toBeCloseTo((await shelfCover(page, one.title).boundingBox())!.width, 0);
  // opening it again starts over: the Opening grows the closed Book, whose Cover Turns onto the first Page
  run = await tapCover(page, one.title);
  expect(grows(run)!.to).toBe(`${run.closedW}px`);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  for (let n = 3; n <= endStep(one.slug); n++) await next(page).click();
  await expect(counter(page)).toContainText(stepAt(endStep(one.slug), one.slug));
  run = await back(page);
  expect(grows(run)).toBeDefined();
  // from the End card the Shelf starts the Book again: the Opening runs to its end, onto the Cover, which then Turns
  run = await tapCover(page, one.title);
  expect(grows(run)).toBeDefined();
  expect(grows(run)!.to).toBe(`${run.closedW}px`);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
});

test('reopening a Book from the Shelf shows no End card on the way (#157) @release', async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  await tapCover(page, one.title);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  await back(page);
  // every frame of the Opening: is an End card on screen? It lies under the curl, so it shows whenever the curl has not
  // drawn yet; a curl drawn on the earlier visit and set up again behind the Opening has not. The curl set up during
  // the Opening is hidden, its End card with it (#239)
  await page.evaluate(() => {
    const w = window as unknown as { endSeen: boolean };
    w.endSeen = false;
    const tick = () => {
      if (document.documentElement.matches(':active-view-transition'))
        w.endSeen ||= [...document.querySelectorAll('.end-card')].some((e) =>
          e.checkVisibility({ visibilityProperty: true }),
        );
      requestAnimationFrame(tick);
    };
    tick();
  });
  await tapCover(page, one.title);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  expect(await page.evaluate(() => (window as unknown as { endSeen: boolean }).endSeen)).toBe(false);
});

const heading = (page: Page, title: string) =>
  page.getByRole('heading', { level: 1, name: title }).locator('visible=true');

test('a tap on Cover N opens Book N: after load, after returning from a Book, and after a Switch there (#209) @release', async ({
  page,
}) => {
  test.slow(); // CI's software WebGL
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  for (const book of [one, two, one]) {
    await tapCover(page, book.title);
    await expect(page).toHaveURL(`/en/books/${book.slug}`);
    await expect(heading(page, book.title)).toBeVisible();
    await back(page);
  }
  // a Switch replaces the URL in place: Next still keeps Book one's Screen, now showing Book two, for its next visit
  await tapCover(page, one.title);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  await page.keyboard.press('ArrowDown');
  await expect(heading(page, two.title)).toBeVisible();
  await landed(page);
  await back(page);
  const run = await tapCover(page, one.title);
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  await expect(heading(page, one.title)).toBeVisible();
  expect(run.groups.map((g) => g.name)).toContain(`cover-${one.slug}`);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
});

test('on a phone, a tap on each Cover opens its Book, also after the Shelf is scrolled (#209) @keep', async ({
  page,
}) => {
  await recordTransitions(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en');
  await hydrated(page);
  await tapCover(page, one.title);
  await expect(heading(page, one.title)).toBeVisible();
  await back(page);
  await page.locator('.shelf').evaluate((e) => e.scrollTo({ left: e.scrollWidth }));
  await tapCover(page, two.title);
  await expect(page).toHaveURL(`/en/books/${two.slug}`);
  await expect(heading(page, two.title)).toBeVisible();
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`at ${size.width}×${size.height} the Shelf preloads, after its own images, the Pages each Cover Turn shows, as the copies the viewer loads (#241) @unit`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const asked: { url: string; onShelf: boolean }[] = [];
    let onShelf = true;
    page.on(
      'request',
      (r) =>
        /\/books\/placeholder-[a-z]+\/[0-9a-f]+-\d+\.(webp|avif)$/.test(r.url()) &&
        asked.push({ url: new URL(r.url()).pathname, onShelf }),
    );
    await page.goto('/en');
    await hydrated(page);
    // the Covers and the first Pages: the Shelf shows only Covers, so a Page image is the preload
    const pageImages = (slug: string) => asked.filter((a) => a.onShelf && a.url.startsWith(`/books/${slug}/`));
    await expect.poll(() => pageImages(one.slug).length).toBeGreaterThanOrEqual(3);
    await expect.poll(() => pageImages(two.slug).length).toBeGreaterThanOrEqual(3);

    // the Shelf's own Cover images were in before the first preload started
    const order = await page.evaluate(() => {
      const shelf = new Set(
        [...document.querySelectorAll<HTMLImageElement>('.shelf img')].map((i) => new URL(i.currentSrc).pathname),
      );
      const entries = performance
        .getEntriesByType('resource')
        .filter((e) => /\/books\//.test(e.name)) as PerformanceResourceTiming[];
      const own = entries.filter((e) => shelf.has(new URL(e.name).pathname));
      const preload = entries.filter((e) => !shelf.has(new URL(e.name).pathname));
      return {
        ownEnd: Math.max(...own.map((e) => e.responseEnd)),
        preloadStart: Math.min(...preload.map((e) => e.startTime)),
        own: own.length,
      };
    });
    expect(order.own).toBeGreaterThanOrEqual(2);
    expect(order.preloadStart).toBeGreaterThanOrEqual(order.ownEnd);

    // opening a Book asks for no Page image the Shelf did not already load
    onShelf = false;
    await page.getByRole('link', { name: one.title }).click();
    await expect(counter(page)).toHaveText(/^2 \//, { timeout: 15_000 });
    // the Pages past those load once the Book is open; a preloaded Page is never asked for again at another size
    const preloaded = new Set(pageImages(one.slug).map((a) => a.url));
    const hash = (url: string) => url.split('/').pop()!.split('-')[0];
    const hashes = new Set([...preloaded].map(hash));
    expect(
      // its own only: the Books beside it load for the cube, and placeholder Books share pictures
      asked
        .filter((a) => !a.onShelf && a.url.startsWith(`/books/${one.slug}/`))
        .filter((a) => hashes.has(hash(a.url)) && !preloaded.has(a.url))
        .map((a) => a.url),
    ).toEqual([]);
  });
}
