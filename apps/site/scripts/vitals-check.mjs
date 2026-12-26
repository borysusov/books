// `pnpm vitals:check [--runs n]` (#493, ADR-0009 "What the vitals check measures"): how fast the live site loads and
// whether it jumps while it does, for the home screen and Book 1 opened by its own link, at phone and desktop size.
// Run it after a Release. It only loads pages, as a Visitor does, and prints numbers: no title and no address of a Book.
import { createRequire } from 'node:module';
import { nameless, SIZES } from './frames-options.mjs';
import { COLD_NET } from './frames-report.mjs';
import { SITE_URL } from './release.mjs';
import { throttle } from './throttle.mjs';
import { numbers, options, report } from './vitals-report.mjs';

const { chromium } = createRequire(import.meta.url)('@playwright/test');
const HOST = new URL(SITE_URL).hostname;
const CPU = { phone: 4, desktop: 1 }; // times slower than this Mac: Lighthouse's own figures for the two
const QUIET = 3000; // ms without a request, a paint or a shift: the screen is done
const LIMIT = 30_000; // ms for one load
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * In the page, before anything of it: keeps its paints and shifts in `window.__vitals`. Every picture is marked for
 * Element Timing, as LCP leaves out one that fills the window: a phone's open Page. A shift counts also where the
 * browser says it follows an input: nobody touches this page, and a phone-sized window counts its own first size as one.
 */
function record() {
  const kept = (window.__vitals = { paints: [], pictures: [], shifts: [] });
  const watch = (type, keep) =>
    new PerformanceObserver((list) => list.getEntries().forEach(keep)).observe({ type, buffered: true });
  watch('largest-contentful-paint', (e) => kept.paints.push(e.startTime));
  watch('layout-shift', (e) => kept.shifts.push({ at: e.startTime, value: e.value }));
  watch('element', (e) => {
    const { width, height } = e.intersectionRect;
    // a blur is a tiny picture inside the page itself
    kept.pictures.push({ at: e.startTime, area: width * height, blurred: e.url.startsWith('data:') });
  });
  new MutationObserver((changes) => {
    for (const node of changes.flatMap((c) => [...c.addedNodes])) {
      if (!(node instanceof Element)) continue;
      for (const img of [node, ...node.querySelectorAll('img')])
        if (img instanceof HTMLImageElement) img.setAttribute('elementtiming', 'picture');
    }
  }).observe(document, { childList: true, subtree: true });
}

/** One first visit to `path`, in a context of its own (an empty cache), until it is quiet: its numbers. */
async function visit(browser, path, size) {
  const context = await browser.newContext(SIZES[size]);
  try {
    const page = await context.newPage();
    await page.addInitScript(record);
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU[size] });
    let open = 0;
    page.on('request', () => open++);
    for (const end of ['requestfinished', 'requestfailed']) page.on(end, () => open--);
    const answer = await page.goto(SITE_URL + path, { timeout: LIMIT });
    if (!answer.ok()) throw new Error(`the live site answered ${answer.status()}`);
    let seen;
    for (let start = Date.now(), last = start; Date.now() - last < QUIET; await wait(100)) {
      if (Date.now() - start > LIMIT) throw new Error(`not quiet after ${LIMIT / 1000} s`);
      const count = await page.evaluate(() => {
        const { paints, pictures, shifts } = window.__vitals;
        return paints.length + pictures.length + shifts.length + performance.getEntriesByType('resource').length;
      });
      if (open > 0 || count !== seen) last = Date.now();
      seen = count;
    }
    // the window's size only now: a phone's is another one before the page has said how wide it is
    return numbers(await page.evaluate(() => ({ ...window.__vitals, window: innerWidth * innerHeight })));
  } finally {
    await context.close();
  }
}

/** The path of the first Book on the Shelf. */
async function firstBook(browser) {
  const page = await browser.newPage();
  await page.goto(`${SITE_URL}/en`);
  const path = await page.locator('a[href*="/books/"]').first().getAttribute('href');
  await page.close();
  return path;
}

/**
 * A browser of its own behind a slowed line of its own, so two can load at the same time: `measure`'s answer. Headed and
 * on the Mac's GPU, as `frames:check`; QUIC runs over UDP, which the slowed line doesn't carry.
 */
async function slowly(measure) {
  const line = await throttle({ port: 0, host: HOST, target: 443, ...COLD_NET });
  let browser;
  try {
    const slowed = [`--host-resolver-rules=MAP ${HOST}:443 127.0.0.1:${line.address().port}`, '--disable-quic'];
    browser = await chromium.launch({
      headless: false,
      args: ['--use-angle=metal', '--ignore-gpu-blocklist', ...slowed],
    });
    return await measure(browser);
  } finally {
    await browser?.close();
    line.close();
  }
}

/** Both screens' rows for `size`, `runs` loads each, one after another. */
const rowsFor = (size, runs) =>
  slowly(async (browser) => {
    const rows = [];
    for (const [screen, path] of Object.entries({ 'home screen': '/en', 'Book 1': await firstBook(browser) })) {
      const loads = [];
      for (let run = 0; run < runs; run++)
        loads.push(
          await visit(browser, path, size).catch((e) => {
            e.stack = `${screen}, ${size}: ${e.stack}`;
            throw e;
          }),
        );
      rows.push({ screen, size, loads });
    }
    return rows;
  });

process.on('uncaughtException', (e) => {
  console.error(nameless(String(e?.stack ?? e))); // a browser error names the Book it waited for
  process.exit(1);
});
const { runs } = options(process.argv.slice(2));
// both sizes at the same time: twice as quick, and the numbers stay within their usual spread (#493)
const sizes = await Promise.all(Object.keys(SIZES).map((size) => rowsFor(size, runs)));
const rows = sizes[0].flatMap((_, i) => sizes.map((screens) => screens[i]));
console.log(
  `${SITE_URL}, first visits in Chromium on a line of ${COLD_NET.down} Mbit/s with ${COLD_NET.rtt} ms of delay, ` +
    `the processor ${CPU.phone} times slower for the phone. Median of ${runs} loads (lowest to highest).\n`,
);
console.log(report(rows));
console.log(
  "\nA Book's LCP also counts what a Visitor cannot see: the next Books, made ready for the Switch (desktop), and a text " +
    'under the Page (phone). Its picture tells when the Book is there. See ADR-0009, "What the vitals check measures".',
);
