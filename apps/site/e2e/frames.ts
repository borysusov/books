import { expect, test, type Page } from '@playwright/test';
import { hydrated } from './hydrated';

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

/** Plays `act` while Chrome streams every painted frame, then saves a strip to `screenshots/frames/<name>.png`. */
async function strip(page: Page, name: string, act: () => Promise<unknown>, until?: () => Promise<unknown>) {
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
  const t0 = await page.evaluate(() => (window as unknown as { framesInput: Promise<number> }).framesInput);
  await until?.(); // a motion that starts later than its input: a tap held until the Shelf hydrates (#384)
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

test('frame strips of the Opening, the Cover Turns, Page Turns, a Switch, both bounces and the Book info opening and closing', async ({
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
  await strip(page, 'bounce-first', () => page.keyboard.press('ArrowUp'));
  await strip(page, 'switch', () => page.keyboard.press('ArrowDown'));

  await visit(page, '/en/books/placeholder-three');
  // a second Switch asked for while the first cube turns runs once it settles (#291)
  await strip(page, 'switch-twice', () => page.keyboard.press('ArrowUp').then(() => page.keyboard.press('ArrowUp')));
  await visit(page, '/en/books/placeholder-three');
  await strip(page, 'bounce-last', () => page.keyboard.press('ArrowDown'));
  await strip(page, 'book-info-open', () => page.getByRole('button', { name: 'About this book' }).click());
  await strip(page, 'book-info-close', () => page.keyboard.press('Escape'));
  // to placeholder-two, whose Title rows have no Translated title in Belarusian, placeholder-three's one (#253)
  await visit(page, '/be/books/placeholder-three');
  await strip(page, 'switch-title-rows', () => page.keyboard.press('ArrowUp'));
  // the landscape Book's Cover lands as its left Board, no wider than while it turned (#295)
  await visit(page, '/en/books/placeholder-three');
  await strip(page, 'cover-turn-landscape', () => page.keyboard.press('ArrowRight'));
});

test('frame strip of the Opening on a first visit: nothing cached, a slow line, a tap soon after the Shelf shows (#384)', async ({
  playwright,
  browserName,
  launchOptions,
  baseURL,
}) => {
  // a browser of its own: one that has drawn the curl before keeps its compiled shaders, across contexts too
  const browser = await playwright[browserName].launch(launchOptions);
  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      reducedMotion: 'no-preference',
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    // a phone on 4G: 150 ms round trip, 9 Mbit/s down, 1.5 up (frames:check's COLD_NET)
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: (9e6 / 8) | 0,
      uploadThroughput: (1.5e6 / 8) | 0,
    });
    await page.goto('/en', { waitUntil: 'commit' });
    await page.waitForTimeout(500);
    await strip(
      page,
      'opening-cold',
      () => page.getByRole('link', { name: 'Книга-заглушка' }).click({ noWaitAfter: true }),
      () => page.waitForURL(/\/books\//, { timeout: 30_000 }),
    );
  } finally {
    await browser.close();
  }
});
