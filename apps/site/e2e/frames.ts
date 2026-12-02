import { expect, test, type Page } from '@playwright/test';
import { hydrated } from './hydrated';

// Run by `pnpm frames` (playwright.frames.config.ts), not by e2e. The placeholder Books from
// `features/books/scripts/seed.ts`, in Shelf order: placeholder-one (Cover + 2 Pages), -two, -three.
const SPACED = 11; // evenly spaced frames from the key press to the motion's last frame, then the settled screenshot
const QUIET_MS = 1000; // no new frame for this long: the motion is over

test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, reducedMotion: 'no-preference' });

const counter = (page: Page) => page.locator('.book-counter:visible');
const visit = async (page: Page, path: string) => {
  await page.goto(path);
  await hydrated(page);
  await expect(counter(page)).toContainText('1 /'); // the viewer reports once its pages are in
};

/** Plays `act` while Chrome streams every painted frame, then saves a strip to `screenshots/frames/<name>.png`. */
async function strip(page: Page, name: string, act: () => Promise<unknown>) {
  const cdp = await page.context().newCDPSession(page);
  const frames: { t: number; data: string }[] = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ t: metadata.timestamp! * 1000, data });
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: 1280, maxHeight: 800 });
  await expect.poll(() => frames.length).toBeGreaterThan(0); // the frame before the motion
  const t0 = Date.now();
  await act();
  await expect.poll(() => Date.now() - Math.max(t0, frames.at(-1)!.t), { timeout: 10_000 }).toBeGreaterThan(QUIET_MS);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();

  const end = Math.max(t0, frames.at(-1)!.t);
  const picks = Array.from({ length: SPACED }, (_, i) => {
    const at = t0 + ((end - t0) * i) / (SPACED - 1);
    const f = frames.findLast((f) => f.t <= at) ?? frames[0]!;
    return { label: `+${Math.round(at - t0)} ms`, src: `data:image/jpeg;base64,${f.data}` };
  });
  const settled = (await page.screenshot({ type: 'jpeg', quality: 90, scale: 'css' })).toString('base64');
  picks.push({ label: 'settled', src: `data:image/jpeg;base64,${settled}` });

  const sheet = await page.context().newPage();
  await sheet.setViewportSize({ width: 1984, height: 800 });
  await sheet.setContent(`<body style="margin:0;padding:10px;font:16px system-ui;background:#fff">
    <h1 style="font-size:20px;margin:0 0 8px">${name}: ${frames.length} frames painted in ${Math.round(end - t0)} ms</h1>
    <div style="display:grid;grid-template-columns:repeat(4,480px);gap:4px">
      ${picks.map((p) => `<figure style="margin:0"><img src="${p.src}" style="width:480px;display:block;outline:1px solid #ccc"><figcaption>${p.label}</figcaption></figure>`).join('')}
    </div></body>`);
  await sheet.screenshot({ path: `screenshots/frames/${name}.png`, fullPage: true });
  await sheet.close();
}

test('frame strips of the Opening, the Cover Turn, Page Turns, a Switch and both bounces', async ({ page }) => {
  await page.goto('/en');
  await hydrated(page);
  await strip(page, 'opening', () => page.getByRole('link', { name: 'Книга-заглушка' }).click());

  await visit(page, '/en/books/placeholder-one'); // a direct visit: the Book is closed, the Cover not yet Turned
  await strip(page, 'cover-turn', () => page.keyboard.press('ArrowRight'));
  await strip(page, 'page-turn-forward', () => page.keyboard.press('ArrowRight'));
  await strip(page, 'page-turn-back', () => page.keyboard.press('ArrowLeft'));
  await strip(page, 'bounce-first', () => page.keyboard.press('ArrowUp'));
  await strip(page, 'switch', () => page.keyboard.press('ArrowDown'));

  await visit(page, '/en/books/placeholder-three');
  await strip(page, 'bounce-last', () => page.keyboard.press('ArrowDown'));
});
