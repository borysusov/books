import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import { hydrated } from './hydrated';

// The placeholder Books from `features/books/scripts/seed.ts`, in Shelf order: placeholder-one (Cover + 2 Pages), placeholder-two.
const one = { slug: 'placeholder-one', title: 'Книга-заглушка' };
const two = { slug: 'placeholder-two', title: 'Кніга-заглушка' };

// `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
const counter = (page: Page) => page.locator('.book-counter:visible');
/**
 * A Switch has landed: the cube is gone, which it does once the viewer has the next Book's Pages in. On CI's software
 * WebGL that load takes seconds; switch.e2e.ts gives it the same 20 s (#251).
 */
const landed = (page: Page) => expect(page.locator('.cube')).toHaveCount(0, { timeout: 20_000 });

type Run = { groups: { name: string; from: string | undefined; to: string | undefined }[]; finished: boolean; startedAt: number; finishedAt?: number; closedW?: number; closed?: { w: number; h: number; radius: string } };

/** Records every View Transition the page starts: its groups (with their first and last width) once it is ready. */
const recordTransitions = (page: Page) =>
  page.addInitScript(() => {
    const runs: Run[] = ((window as unknown as { runs: Run[] }).runs = []);
    const start = Document.prototype.startViewTransition;
    if (!start) return;
    Document.prototype.startViewTransition = function (this: Document, arg: Parameters<typeof start>[0]) {
      const t = start.call(this, arg);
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
      void t.finished.finally(() => Object.assign(run, { finished: true, finishedAt: performance.now(), closedW: closed()?.w, closed: closed() }));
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

/** Records when the Cover Turn starts: the closed Book under the canvas goes, the curl's Cover lifts off it. */
const recordTurn = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { turnAt?: number };
    let shown = false;
    new MutationObserver(() => {
      const now = [...document.querySelectorAll<HTMLElement>('.book-closed')].some((e) => e.checkVisibility({ visibilityProperty: true }));
      if (shown && !now) w.turnAt ??= performance.now();
      shown = now;
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  });
const turnStart = (page: Page) => page.evaluate(() => (window as unknown as { turnAt: number }).turnAt);

const shelfCover = (page: Page, title: string) => page.getByRole('link', { name: title }).locator('picture');
/**
 * How long after the grow the Cover Turn may start: 60 ms (a few frames) on a real GPU. On software WebGL (CI's
 * SwiftShader) the first frames after the View Transition take ~0.3–1.3 s however early the curl is ready (#254: in a
 * failing CI run it was in and drawn 63 ms before the grow ended), so there it only has to come within 1.5 s. Smoothness
 * is guarded by frame measurements on the real Books on a real GPU (`docs/plan.md`, owner rule), not by this bound.
 */
const turnBound = async (page: Page) => {
  const software = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software/i.test(renderer);
  });
  return software ? 1500 : 60;
};
const next = (page: Page) => page.getByRole('button', { name: en.Book.next }).locator('visible=true');

test('tapping a Cover grows it into the closed Book, then the Cover Turns once by itself (#161)', async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  const thumb = (await shelfCover(page, one.title).boundingBox())!;
  const run = await open(page, one.title);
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
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
});

test('a direct visit to a Book URL has no Opening', async ({ page }) => {
  await recordTransitions(page);
  await page.goto(`/en/books/${one.slug}`);
  await expect(counter(page)).toHaveText(/^1 \/ 4/);
  expect(await runs(page)).toEqual([]);
  await expect(page.locator('.book-closed')).toHaveCount(0); // and no Cover copy but the curl's
});

const back = (page: Page) => transition(page, () => page.getByRole('link', { name: en.Book.back }).locator('visible=true').click());

test('going back shrinks the closed Book into its thumbnail, the current one after a Switch', async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  await open(page, one.title);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
  await page.keyboard.press('ArrowDown'); // Switch to the next Book
  await expect(page.getByRole('heading', { level: 1, name: two.title }).locator('visible=true')).toBeVisible();
  await landed(page); // settled, and the viewer has the new Book's pages in
  await expect(counter(page)).toHaveText(/^1 \//); // a Switch lands on the closed Cover: no Turn by itself (#161)
  const run = await back(page);
  await expect(page).toHaveURL('/en');
  const morph = run.groups.find((g) => g.name === `cover-${two.slug}`);
  expect(parseFloat(morph!.to!)).toBeCloseTo((await shelfCover(page, two.title).boundingBox())!.width, 0);
  expect(run.groups.map((g) => g.name)).not.toContain(`cover-${one.slug}`);
});

test('reduced motion: the Shelf and the closed Book crossfade, nothing grows, and the Book lands on the first Page', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  const names = (await open(page, one.title)).groups.map((g) => g.name);
  expect(names).toContain('root');
  expect(names.filter((n) => n.startsWith('cover-'))).toEqual([]);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
});

test('without View Transitions support a Cover is plain navigation', async ({ page }) => {
  await page.addInitScript(() => delete (Document.prototype as Partial<Document>).startViewTransition);
  await page.goto('/en');
  await hydrated(page);
  await page.getByRole('link', { name: one.title }).click();
  await page.waitForURL(`/en/books/${one.slug}`);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
});

test('the Opening starts on the click, no WebGL set-up runs during it (#157), and the Cover Turns as it lands (#239)', async ({ page }) => {
  await recordTransitions(page);
  // when each WebGL context is made: the curl's set-up is a long task that would freeze the animation; it is made on
  // the Shelf (warmUp)
  await page.addInitScript(() => {
    const w = window as unknown as { contexts: number[]; turnAt?: number };
    w.contexts = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: Parameters<typeof get>) {
      if (String(a[0]).startsWith('webgl')) w.contexts.push(performance.now());
      return get.apply(this, a);
    } as typeof get;
  });
  await recordTurn(page);
  // the Book screen's own request: the Shelf's prefetches (`next-router-prefetch`) may still be on their way
  const requests: string[] = [];
  page.on('request', (r) => r.url().includes(`/books/${one.slug}?_rsc`) && !r.headers()['next-router-prefetch'] && requests.push(r.url()));
  await page.goto('/en');
  await hydrated(page);
  const run = await open(page, one.title);
  // the Shelf prefetched it in full: the click waits for no request
  expect(requests).toEqual([]);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
  const contexts = await page.evaluate(() => (window as unknown as { contexts: number[] }).contexts);
  const turnAt = await turnStart(page);
  expect(contexts.filter((t) => t >= run.startedAt && t <= run.finishedAt!)).toEqual([]);
  // no still moment between the grow and the Turn: the curl started during the Opening, with its Pages in by its end.
  // a few frames on a real GPU, more on software WebGL (turnBound)
  expect(turnAt - run.finishedAt!).toBeGreaterThanOrEqual(0);
  expect(turnAt - run.finishedAt!).toBeLessThan(await turnBound(page));
});

test('the reverse Opening plays from a later Page and the End card; the Shelf always reopens at the Cover, which Turns (#157, #195)', async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  const grows = (run: Run) => run.groups.find((g) => g.name === `cover-${one.slug}`);
  await open(page, one.title);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
  await next(page).click();
  await expect(counter(page)).toHaveText(/^3 \/ 4/);
  // from a later Page: going back shrinks the Book into its thumbnail
  let run = await back(page);
  expect(parseFloat(grows(run)!.to!)).toBeCloseTo((await shelfCover(page, one.title).boundingBox())!.width, 0);
  // opening it again starts over: the Opening grows the closed Book, whose Cover Turns onto the first Page
  run = await open(page, one.title);
  expect(grows(run)!.to).toBe(`${run.closedW}px`);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
  await next(page).click();
  await next(page).click();
  await expect(counter(page)).toHaveText(/^4 \/ 4/);
  run = await back(page);
  expect(grows(run)).toBeDefined();
  // from the End card the Shelf starts the Book again: the Opening runs to its end, onto the Cover, which then Turns
  run = await open(page, one.title);
  expect(grows(run)).toBeDefined();
  expect(grows(run)!.to).toBe(`${run.closedW}px`);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
});

test('reopening a Book from the Shelf shows no End card on the way (#157)', async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  await open(page, one.title);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
  await back(page);
  // every frame of the Opening: is an End card on screen? It lies under the curl, so it shows whenever the curl has not
  // drawn yet; a curl drawn on the earlier visit and set up again behind the Opening has not. The curl set up during
  // the Opening is hidden, its End card with it (#239)
  await page.evaluate(() => {
    const w = window as unknown as { endSeen: boolean };
    w.endSeen = false;
    const tick = () => {
      if (document.documentElement.matches(':active-view-transition')) w.endSeen ||= [...document.querySelectorAll('.end-card')].some((e) => e.checkVisibility({ visibilityProperty: true }));
      requestAnimationFrame(tick);
    };
    tick();
  });
  await open(page, one.title);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
  expect(await page.evaluate(() => (window as unknown as { endSeen: boolean }).endSeen)).toBe(false);
});

const heading = (page: Page, title: string) => page.getByRole('heading', { level: 1, name: title }).locator('visible=true');

test('a tap on Cover N opens Book N: after load, after returning from a Book, and after a Switch there (#209)', async ({ page }) => {
  await recordTransitions(page);
  await page.goto('/en');
  await hydrated(page);
  for (const book of [one, two, one]) {
    await open(page, book.title);
    await expect(page).toHaveURL(`/en/books/${book.slug}`);
    await expect(heading(page, book.title)).toBeVisible();
    await back(page);
  }
  // a Switch replaces the URL in place: Next still keeps Book one's Screen, now showing Book two, for its next visit
  await open(page, one.title);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
  await page.keyboard.press('ArrowDown');
  await expect(heading(page, two.title)).toBeVisible();
  await landed(page);
  await back(page);
  const run = await open(page, one.title);
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  await expect(heading(page, one.title)).toBeVisible();
  expect(run.groups.map((g) => g.name)).toContain(`cover-${one.slug}`);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
});

test('on a phone, a tap on each Cover opens its Book, also after the Shelf is scrolled (#209)', async ({ page }) => {
  await recordTransitions(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en');
  await hydrated(page);
  await open(page, one.title);
  await expect(heading(page, one.title)).toBeVisible();
  await back(page);
  await page.locator('.shelf').evaluate((e) => e.scrollTo({ left: e.scrollWidth }));
  await open(page, two.title);
  await expect(page).toHaveURL(`/en/books/${two.slug}`);
  await expect(heading(page, two.title)).toBeVisible();
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`at ${size.width}×${size.height} the Shelf preloads, after its own images, the Pages each Cover Turn shows, as the copies the viewer loads (#241)`, async ({ page }) => {
    await page.setViewportSize(size);
    const asked: { url: string; onShelf: boolean }[] = [];
    let onShelf = true;
    page.on('request', (r) => /\/books\/placeholder-[a-z]+\/[0-9a-f]+-\d+\.(webp|avif)$/.test(r.url()) && asked.push({ url: new URL(r.url()).pathname, onShelf }));
    await page.goto('/en');
    await hydrated(page);
    // the Covers and the first Pages: the Shelf shows only Covers, so a Page image is the preload
    const pageImages = (slug: string) => asked.filter((a) => a.onShelf && a.url.startsWith(`/books/${slug}/`));
    await expect.poll(() => pageImages(one.slug).length).toBeGreaterThanOrEqual(3);
    await expect.poll(() => pageImages(two.slug).length).toBeGreaterThanOrEqual(3);

    // the Shelf's own Cover images were in before the first preload started
    const order = await page.evaluate(() => {
      const shelf = new Set([...document.querySelectorAll<HTMLImageElement>('.shelf img')].map((i) => new URL(i.currentSrc).pathname));
      const entries = performance.getEntriesByType('resource').filter((e) => /\/books\//.test(e.name)) as PerformanceResourceTiming[];
      const own = entries.filter((e) => shelf.has(new URL(e.name).pathname));
      const preload = entries.filter((e) => !shelf.has(new URL(e.name).pathname));
      return { ownEnd: Math.max(...own.map((e) => e.responseEnd)), preloadStart: Math.min(...preload.map((e) => e.startTime)), own: own.length };
    });
    expect(order.own).toBeGreaterThanOrEqual(2);
    expect(order.preloadStart).toBeGreaterThanOrEqual(order.ownEnd);

    // opening a Book asks for no Page image the Shelf did not already load
    onShelf = false;
    await page.getByRole('link', { name: one.title }).click();
    await expect(counter(page)).toHaveText(/^2 \//, { timeout: 15_000 });
    const preloaded = new Set(pageImages(one.slug).map((a) => a.url));
    expect(asked.filter((a) => !a.onShelf && !preloaded.has(a.url)).map((a) => a.url)).toEqual([]);
  });
}

test('on a slow connection, after the Shelf has been idle a moment, the Cover still Turns as it lands (#241)', async ({ page }) => {
  await recordTransitions(page);
  await recordTurn(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 600, downloadThroughput: -1, uploadThroughput: -1 });
  // the Shelf idle a moment: its Covers (AVIF) are in, and the first Pages' web copies (WebP), when it preloads them
  const webp: string[] = [];
  page.on('requestfinished', (r) => r.url().includes(`/books/${one.slug}/`) && r.url().endsWith('.webp') && webp.push(r.url()));
  await page.goto('/en');
  await hydrated(page);
  await expect.poll(() => webp.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(3);
  const run = await open(page, one.title);
  await expect(counter(page)).toHaveText(/^2 \/ 4/);
  const turnAt = await turnStart(page);
  // as on a fast connection (#239): without the Shelf's preload the Turn waits ~600 ms more for the Pages
  expect(turnAt - run.finishedAt!).toBeGreaterThanOrEqual(0);
  expect(turnAt - run.finishedAt!).toBeLessThan(await turnBound(page));
});
