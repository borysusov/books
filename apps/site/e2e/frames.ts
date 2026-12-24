import { expect, test, type Page } from '@playwright/test';
import { hydrated } from './hydrated';
import { endStep, stepAt } from './stored';
// @ts-expect-error: a plain .mjs script, shared with `pnpm frames:check`
import { COLD_NET } from '../scripts/frames-report.mjs';
// @ts-expect-error: the same
import { clearMetalCache } from '../scripts/metal-cache.mjs';

// Run by `pnpm frames` (playwright.frames.config.ts), not by e2e. The placeholder Books from
// `features/books/scripts/seed.ts`, in Shelf order, in the real Books' shapes (#272): all Spreads; placeholder-three has
// landscape Pages; in Belarusian placeholder-two has no Translated title, placeholder-three one.
const SPACED = 11; // evenly spaced frames from the input to the motion's last frame, then the settled screenshot
const QUIET_MS = 1000; // no new frame for this long: the motion is over
// `FRAMES_LATENCY=600 pnpm frames`: every request takes this many ms more, as on a slow connection (#241)
const LATENCY = Number(process.env.FRAMES_LATENCY ?? 0);

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: 'no-preference' });

const counter = (page: Page) => page.locator('.book-counter:visible');
const visit = async (page: Page, path: string) => {
  await page.goto(path);
  await hydrated(page);
  await expect(counter(page)).toContainText('1 /'); // the viewer reports once its pages are in
};

/**
 * Plays `act` while Chrome streams every painted frame, then saves a strip to `screenshots/frames/<name>.png`. With
 * `start`, the strip starts at the epoch ms it resolves to rather than at the input: a motion that starts later.
 */
async function strip(page: Page, name: string, act: () => Promise<unknown>, start?: () => Promise<number>) {
  const cdp = await page.context().newCDPSession(page);
  const frames: { t: number; data: string }[] = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ t: metadata.timestamp! * 1000, data });
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1280, maxHeight: 800 });
  await expect.poll(() => frames.length).toBeGreaterThan(0); // the frame before the motion
  // 0 ms is when the input reaches the page, not when Playwright is called: a click first waits up to ~1 s for the
  // target to be actionable (#227). Event and screencast times are both ms since the epoch.
  // The listener is in place before the input is sent: Chrome may deliver a key press ahead of a pending evaluate,
  // which then waits for an input that already came, until the test times out (#314).
  await page.evaluate(() => {
    const w = window as unknown as { framesInput?: Promise<number> };
    w.framesInput = new Promise<number>((done) => {
      const at = (e: Event) => done(performance.timeOrigin + e.timeStamp);
      for (const type of ['pointerdown', 'keydown']) addEventListener(type, at, { capture: true, once: true });
    });
  });
  await act();
  const input = await page.evaluate(() => (window as unknown as { framesInput: Promise<number> }).framesInput);
  const t0 = start ? await start() : input; // a tap held until the Shelf hydrates starts its Opening later (#384)
  await expect.poll(() => Date.now() - Math.max(t0, frames.at(-1)!.t), { timeout: 10_000 }).toBeGreaterThan(QUIET_MS);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();

  const end = Math.max(t0, frames.at(-1)!.t);
  // the longest time the screen stood still during the motion: a dropped frame shows as a gap over ~17 ms
  const times = [t0, ...frames.map((f) => f.t).filter((t) => t > t0)];
  const gap = Math.round(Math.max(0, ...times.slice(1).map((t, i) => t - times[i]!)));
  const picks = Array.from({ length: SPACED }, (_, i) => {
    const at = t0 + ((end - t0) * i) / (SPACED - 1);
    // the first strip frame is the first painted after the input; the others, what was on screen at their time
    const f = (i === 0 ? frames.find((f) => f.t > t0) : frames.findLast((f) => f.t <= at)) ?? frames[0]!;
    return { label: `+${Math.round(at - t0)} ms`, src: `data:image/jpeg;base64,${f.data}` };
  });
  const settled = (await page.screenshot({ type: 'jpeg', quality: 90, scale: 'css' })).toString('base64');
  picks.push({ label: 'settled', src: `data:image/jpeg;base64,${settled}` });

  const sheet = await page.context().newPage();
  await sheet.setViewportSize({ width: 1984, height: 800 });
  await sheet.setContent(`<body style="margin:0;padding:10px;font:16px system-ui;background:#fff">
    <h1 style="font-size:20px;margin:0 0 8px">${name}: ${frames.length} frames painted in ${Math.round(end - t0)} ms, longest gap ${gap} ms</h1>
    <div style="display:grid;grid-template-columns:repeat(4,480px);gap:4px">
      ${picks.map((p) => `<figure style="margin:0"><img src="${p.src}" style="width:480px;display:block;outline:1px solid #ccc"><figcaption>${p.label}</figcaption></figure>`).join('')}
    </div></body>`);
  await sheet.screenshot({ path: `screenshots/frames/${name}.png`, fullPage: true });
  await sheet.close();
}

// first in the file: no other test browser may run when it starts (`clearMetalCache`)
test('frame strip of the Opening on a first visit: nothing cached, a slow line, a tap soon after the Shelf shows (#384)', async ({
  playwright,
  browserName,
  launchOptions,
  baseURL,
}) => {
  // a new browser: one that has drawn the site before keeps its compiled GPU programs, and macOS for the next one too
  clearMetalCache(playwright[browserName].executablePath());
  const browser = await playwright[browserName].launch(launchOptions);
  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      reducedMotion: 'no-preference',
    });
    // when the Opening's View Transition starts, ms since the epoch
    await context.addInitScript(() => {
      const start = Document.prototype.startViewTransition;
      Document.prototype.startViewTransition = function (this: Document, arg: Parameters<typeof start>[0]) {
        const t = start.call(this, arg);
        // not the Shelf's own, unseen (rehearsal.ts)
        if (!('rehearsal' in document.documentElement.dataset))
          (window as unknown as { openingAt?: number }).openingAt ??= performance.timeOrigin + performance.now();
        return t;
      };
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    // frames:check's first-visit line (COLD_NET): a phone on 4G
    const { rtt, down, up } = COLD_NET as { rtt: number; down: number; up: number };
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: rtt,
      downloadThroughput: (down * 1e6) / 8,
      uploadThroughput: (up * 1e6) / 8,
    });
    await page.goto('/en', { waitUntil: 'commit' });
    await page.waitForTimeout(500);
    await strip(
      page,
      'opening-cold',
      () => page.getByRole('link', { name: 'Книга-заглушка' }).click({ noWaitAfter: true }),
      () =>
        page
          .waitForFunction(() => (window as unknown as { openingAt?: number }).openingAt, null, { timeout: 30_000 })
          .then((at) => at.jsonValue() as Promise<number>),
    );
  } finally {
    await browser.close();
  }
});

test('frame strips of the Opening, the Cover Turns, Page Turns, the Book closing, Switches, both wrapping ones too, and the Book info opening and closing', async ({
  page,
}) => {
  if (LATENCY) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: LATENCY,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }
  await page.goto('/en');
  await hydrated(page);
  // the Shelf idle a moment, as a Visitor looks at it before a tap: its preload of the first Pages (WebP) is in (#241)
  const webp = () =>
    page.evaluate(
      () => performance.getEntriesByType('resource').filter((e) => /placeholder-one\/.*\.webp$/.test(e.name)).length,
    );
  await expect.poll(webp).toBeGreaterThanOrEqual(3);
  await strip(page, 'opening', () => page.getByRole('link', { name: 'Книга-заглушка' }).click());

  await visit(page, '/en/books/placeholder-one'); // a direct visit: the Book is closed, the Cover not yet Turned
  await strip(page, 'cover-turn', () => page.keyboard.press('ArrowRight'));
  await strip(page, 'page-turn-forward', () => page.keyboard.press('ArrowRight'));
  await strip(page, 'page-turn-back', () => page.keyboard.press('ArrowLeft'));
  // up from the first Book to the last, and down from the last back to the first (#406)
  await strip(page, 'switch-wrap-up', () => page.keyboard.press('ArrowUp'));
  await strip(page, 'switch-wrap-down', () => page.keyboard.press('ArrowDown'));
  await strip(page, 'switch', () => page.keyboard.press('ArrowDown'));

  await visit(page, '/en/books/placeholder-three');
  // a second Switch asked for while the first cube turns runs once it settles (#291)
  await strip(page, 'switch-twice', () => page.keyboard.press('ArrowUp').then(() => page.keyboard.press('ArrowUp')));
  await visit(page, '/en/books/placeholder-three');
  await strip(page, 'book-info-open', () => page.getByRole('button', { name: 'About this book' }).click());
  await strip(page, 'book-info-close', () => page.keyboard.press('Escape'));
  // to placeholder-two, whose Title rows have no Translated title in Belarusian, placeholder-three's one (#253)
  await visit(page, '/be/books/placeholder-three');
  await strip(page, 'switch-title-rows', () => page.keyboard.press('ArrowUp'));
  // the landscape Book's Cover lands as its left Board, no wider than while it turned (#295)
  await visit(page, '/en/books/placeholder-three');
  await strip(page, 'cover-turn-landscape', () => page.keyboard.press('ArrowRight'));
  // the back Board closes the Book, to set beside the Cover Turns, and opens it again (#425)
  for (const [path, name] of [
    ['placeholder-one', 'closing-turn'],
    ['placeholder-three', 'closing-turn-landscape'],
  ] as const) {
    await visit(page, `/en/books/${path}`);
    for (let n = 2; n <= endStep(path); n++) {
      await page.keyboard.press('ArrowRight');
      await expect(counter(page)).toContainText(stepAt(n, path));
    }
    await expect(page.locator('.book-view .end-pastedown')).toHaveCount(1); // in once the Book lies still (#424)
    await strip(page, name, () => page.keyboard.press('ArrowRight'));
    if (name === 'closing-turn') await strip(page, 'closing-turn-back', () => page.keyboard.press('ArrowLeft'));
  }
});
