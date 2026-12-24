import { closedBook, visible } from './closed-book';
import { hydrated } from './hydrated';
import type { Outline } from './pixels';
import { expect, test, type Page } from './test';

// Once a sharp picture of a Book has been on the screen, nothing softer may take its place (#425). Safari asks for a
// picture again for each new `<img>`, though it has just shown it, so here every request after a picture's first is slow.
const AGAIN_MS = 500;
/** A frame this much softer than the Book lying still is a blurred one; a Switch's turned faces stay well above it. */
const SOFT = 0.4;
/** Less contrast than this, 0–255: no Book on the screen yet. */
const BLANK = 24;

test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });

type Look = { sharpness: number; contrast: number };

/** How sharp each picture is inside `box`: the mean change from one px to its neighbours. */
const looks = (page: Page, frames: string[], box: Outline) =>
  page.evaluate(
    async ({ frames, box }) => {
      const out: { sharpness: number; contrast: number }[] = [];
      for (const src of frames) {
        const img = new Image();
        img.src = src;
        await img.decode();
        const k = img.width / innerWidth;
        const [w, h] = [Math.floor(box.width * k), Math.floor(box.height * k)];
        const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
        c.drawImage(img, -box.x * k, -box.y * k);
        const d = c.getImageData(0, 0, w, h).data;
        const at = (x: number, y: number) => d[4 * (y * w + x) + 1]!;
        let [sum, min, max] = [0, 255, 0];
        for (let y = 1; y < h - 1; y++)
          for (let x = 1; x < w - 1; x++) {
            const v = at(x, y);
            sum += Math.abs(4 * v - at(x - 1, y) - at(x + 1, y) - at(x, y - 1) - at(x, y + 1));
            min = Math.min(min, v);
            max = Math.max(max, v);
          }
        out.push({ sharpness: sum / (w * h), contrast: max - min });
      }
      return out;
    },
    { frames, box },
  );

/** Every frame Chrome paints from before `act` until `settled`. */
async function film(page: Page, act: () => Promise<unknown>, settled: () => Promise<unknown>) {
  const cdp = await page.context().newCDPSession(page);
  const frames: string[] = [];
  cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
    frames.push(`data:image/png;base64,${data}`);
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 1280, maxHeight: 800 });
  await expect.poll(() => frames.length).toBeGreaterThan(0);
  await act();
  await settled();
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  return frames;
}

const still = async (page: Page) => `data:image/png;base64,${(await page.screenshot()).toString('base64')}`;

/** Opens the first Book's page, closed on its Cover, with every picture in, and any later request for one slow. */
async function visit(page: Page) {
  const seen = new Set<string>();
  await page.route(/\/books\/placeholder-\w+\/.*\.(webp|avif)$/, async (route) => {
    const url = route.request().url();
    if (seen.has(url)) await new Promise((done) => setTimeout(done, AGAIN_MS));
    seen.add(url);
    await route.continue().catch(() => {}); // the page may be gone by then
  });
  await page.goto('/en/books/placeholder-one');
  await ready(page);
  await page.waitForLoadState('networkidle');
}
const ready = async (page: Page) => {
  await hydrated(page);
  await expect(page.locator('.book-counter:visible')).toContainText('1 /');
};

/** `frames` against the Book lying still before and after: the first softer one, if any. */
async function expectSharp(page: Page, frames: string[], rests: string[], box: Outline) {
  const all: Look[] = await looks(page, [...rests, ...frames], box);
  const limit = SOFT * Math.min(...all.slice(0, rests.length).map((l) => l.sharpness));
  // the measure itself: the same Book, blurred as its placeholder is, must count as soft
  await page.evaluate(() => (document.querySelector<HTMLElement>('.book-main')!.style.filter = 'blur(16px)'));
  const [blurred] = await looks(page, [await still(page)], box);
  expect(blurred!.sharpness, 'a blurred Book is told from a sharp one').toBeLessThan(limit);
  expect(blurred!.contrast).toBeGreaterThan(BLANK);

  const shown = all.slice(rests.length).filter((l) => l.contrast > BLANK);
  expect(shown.length).toBeGreaterThan(0);
  const soft = shown.map(({ sharpness }, i) => ({ frame: i, sharpness })).filter((l) => l.sharpness < limit);
  expect(soft, `frames under ${limit.toFixed(2)}, of ${shown.length}`).toEqual([]);
}

test('a refresh never shows the Cover blurred (#425)', async ({ page }) => {
  await visit(page);
  const cover = visible(page, await closedBook(page));
  // the middle of the Cover: the Titles and ‹ › fade away in its place until it is in
  const box = { ...cover, y: cover.y + cover.height / 4, height: cover.height / 2 };
  const before = await still(page);
  const frames = await film(
    page,
    () => page.reload(),
    async () => {
      await ready(page);
      await page.waitForTimeout(2 * AGAIN_MS); // the slow pictures too
    },
  );
  await expectSharp(page, frames, [before, await still(page)], box);
});

test('a Switch never shows a Book blurred that was sharp, as it leaves, turns and lands (#425)', async ({ page }) => {
  await visit(page);
  const box = visible(page, await closedBook(page));
  const before = await still(page);
  const frames = await film(
    page,
    () => page.keyboard.press('ArrowDown'),
    async () => {
      await expect(page).toHaveURL(/placeholder-two/);
      await expect(page.locator('.book-main')).not.toHaveAttribute('data-switching');
      await page.waitForTimeout(2 * AGAIN_MS);
    },
  );
  await expectSharp(page, frames, [before, await still(page)], box);
});
