// `pnpm frames:check [base]` (#273, ADR-0009): the frame gaps of four motions, the Opening on a first visit in a new
// browser, the Opening, a Page Turn and the Switch cube, and the px a Book moves after a Switch settles, on the real Books
// (BOOKS_STORE), for this checkout and for `base` (default origin/main), side by side. Each is a production build served
// on one port, one at a time: the release build, the plain files Visitors get, or with `--server` the server build
// (#467). It prints numbers only, and Books by Shelf position: never a slug or a Title.
// `--first-visits <n> [--size desktop|phone] [--tap 0.5|3]` (#421) measures only the Opening on a first visit, n runs per
// build, the two builds taking turns run by run: enough to tell a rare freeze from chance.
// `BASE_BOOKS_STORE`: the base's own store, for a base from before a new field in the store, which it refuses to read.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { bookMoved } from './book-moved.mjs';
import { booksStore } from './books-store.mjs';
import { framesBuild } from './frames-build.mjs';
import { clearMetalCache } from './metal-cache.mjs';
import { nameless, options, SIZES, SWITCH_SIZES, TAPS, turns, withoutSlugs } from './frames-options.mjs';
import { COLD_NET, FRAMES, firstVisits, reloaded, report, RUNS } from './frames-report.mjs';
import { STALL, summary } from './regression.mjs';
import { shelfWalk } from './shelf-walk.mjs';
import { throttle } from './throttle.mjs';

const { chromium } = createRequire(import.meta.url)('@playwright/test');
const SITE = resolve(import.meta.dirname, '..');
const PORT = Number(process.env.FRAMES_PORT ?? 3456);
const URL = `http://localhost:${PORT}`;
const { base: BASE, firstVisits: MANY, server: SERVER } = options(process.argv.slice(2));
const BUILD = framesBuild(SERVER);
const SLOW = PORT + 1; // the throttled line in front of the server, for the first visit's Opening (#384)
const TURN_SETTLE = 1000; // ms after a Turn's counter moves before the next: its spring at rest
const WALKS = 4; // round the Shelf, to photograph every pair's settled cube
const LOCALES = ['en', 'be', 'ru', 'pl']; // the Title rows differ between Books in some Site languages only (#253)
const GPU = ['--use-angle=metal', '--ignore-gpu-blocklist']; // the Mac's GPU, as the owner's browser has (#271)
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' }).trim();

const env = {
  ...process.env,
  BOOKS_STORE: booksStore(),
  SESSION_SECRET: 'frames-check-only-secret-frames-check-only',
  OWNER_EMAILS: 'owner@example.com',
  NEXT_TELEMETRY_DISABLED: '1',
};

/** The base's environment: this one's, with a store of its own where it needs one. */
const baseEnv = { ...env, BOOKS_STORE: process.env.BASE_BOOKS_STORE || env.BOOKS_STORE };

/** Whether a server answers on PORT. */
const up = () =>
  fetch(`${URL}/en`).then(
    (r) => r.ok,
    () => false,
  );

/** Builds `site`. What a failed build says is printed without the real Books' slugs, which its paths carry. */
function build(site, env) {
  try {
    BUILD.make(site, execFileSync, { env, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', maxBuffer: 1 << 26 });
  } catch (e) {
    const books = resolve(SITE, env.BOOKS_STORE, 'public/books');
    if (!existsSync(books)) throw new Error('the build failed: BOOKS_STORE is not a local store with public/books');
    console.error(withoutSlugs(e.stderr || String(e), readdirSync(books)));
    throw new Error('the build failed: see above');
  }
}

/** Serves the built site in `site` on PORT, runs `measure`, stops the server. */
async function served(site, env, measure) {
  // another checkout's server there would answer for this build, and be measured as it
  if (await up()) throw new Error(`something already serves ${URL}: wait for it to end, or set FRAMES_PORT`);
  const server = spawn(...BUILD.serve(site, PORT), {
    cwd: site,
    env,
    stdio: 'ignore',
    detached: true,
  });
  try {
    for (let i = 0; ; i++) {
      if (await up()) break;
      if (server.exitCode !== null) throw new Error(`the server on ${URL} stopped (exit ${server.exitCode})`);
      if (i > 120) throw new Error(`no server on ${URL}`);
      await wait(500);
    }
    return await measure();
  } finally {
    if (server.exitCode === null) process.kill(-server.pid); // the whole group: pnpm and next, or node
    for (let i = 0; i < 40 && (await up()); i++) await wait(250); // gone, before the next build is served there
  }
}

/** The Book screen paths in Shelf order, read from the Shelf's links. */
async function books(page) {
  await page.goto(`${URL}/en`);
  const hrefs = await page.locator('a[href*="/books/"]').evaluateAll((as) => as.map((a) => new URL(a.href).pathname));
  return [...new Set(hrefs)];
}

/** The rAF gaps over the FRAMES frames from `act` on: `{ longest, stalls }`. */
async function gaps(page, act) {
  // the recorder lives on the page's window, which a client-side navigation (the Opening) keeps
  await page.evaluate((frames) => {
    window.__gaps = [];
    let last = performance.now();
    const frame = (t) => {
      window.__gaps.push(t - last);
      last = t;
      if (window.__gaps.length < frames) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, FRAMES);
  await act();
  await page.waitForFunction((frames) => window.__gaps.length >= frames, FRAMES, { timeout: 10_000 });
  return summary(await page.evaluate(() => window.__gaps));
}

/** The Opening: a tap on a Shelf Cover. */
async function opening(page, path, size) {
  await page.goto(`${URL}/en`);
  await wait(3000); // the Shelf idle, its preload in, as a Visitor looks before a tap
  const cover = page.locator(`a[href$="${path.replace(/^\/en/, '')}"]`).first();
  return { opening: await gaps(page, () => (size === 'phone' ? cover.tap() : cover.click())) };
}

/**
 * A Page Turn on a directly visited Book: the second, as the first is the Cover's, or on a phone's full screen (#471),
 * which opens on Page 1, a Page's.
 */
async function turn(page, path) {
  await page.goto(`${URL}${path}`);
  const full = page.locator('.phone-turns p'); // for screen readers only: attached, never visible
  const row = page.locator('.book-counter:visible').filter({ hasText: '1 /' });
  await full.or(row).first().waitFor({ state: 'attached', timeout: 10_000 });
  await wait(2000); // hydrated and idle, its first Pages in, as a Visitor looks before the first Turn
  const counter = (await full.count()) ? full : page.locator('.book-counter:visible span[aria-hidden]');
  // a Turn counts only once the counter moved, and the next one waits for it to settle: a key during a Turn's spring
  // can be dropped, and a run that measured a still Book would pass any change
  const press = async () => {
    const at = await counter.textContent();
    const r = await gaps(page, () => page.keyboard.press('ArrowRight'));
    await counter.filter({ hasNotText: new RegExp(`^\\s*${at.trim()}\\s*$`) }).waitFor({ timeout: 10_000 });
    await wait(TURN_SETTLE);
    return r;
  };
  await press();
  return { turn: await press() };
}

/** The Switch cube: down the Shelf from the first Book round to it again, then back up, each Switch's gaps by its pair. */
async function switches(page, paths) {
  await page.goto(`${URL}${paths[0]}`);
  await page.locator('.book-counter:visible').first().waitFor({ timeout: 10_000 });
  await wait(3000); // hydrated and idle, its neighbours' Covers in, as a Visitor looks before a Switch
  const out = {};
  for (const { key, at, to } of shelfWalk(paths.length)) {
    out[`${at}→${to}`] = await gaps(page, () => page.keyboard.press(key));
    await page.waitForFunction(() => !document.querySelector('.cube'), null, { timeout: 10_000 });
    await wait(TURN_SETTLE); // the curl in place and idle before the next Switch
  }
  return out;
}

/** The Switch cube's rAF gaps, RUNS per neighbouring pair, each run in a fresh context; on a desktop, as a phone has no Switch (#471). */
async function cubes(browser, paths) {
  const out = {}; // out[size][pair] = [{ longest, stalls }] per run
  for (const size of SWITCH_SIZES)
    for (let run = 0; run < RUNS; run++) {
      const ctx = await browser.newContext(SIZES[size]);
      try {
        for (const [pair, r] of Object.entries(await switches(await ctx.newPage(), paths)))
          ((out[size] ??= {})[pair] ??= []).push(r);
      } finally {
        await ctx.close();
      }
    }
  return out;
}

/** rAF gaps across each motion, RUNS per Book and size, each run in a fresh context (no remembered position). */
async function motions(browser, paths) {
  const out = {}; // out[motion][size][book] = [{ longest, stalls }] per run
  for (const [size, options] of Object.entries(SIZES))
    for (const [book, path] of paths.entries())
      for (let run = 0; run < RUNS; run++)
        for (const play of [opening, turn]) {
          const ctx = await browser.newContext(options);
          try {
            for (const [motion, r] of Object.entries(await play(await ctx.newPage(), path, size)))
              (((out[motion] ??= {})[size] ??= [])[book] ??= []).push(r);
          } finally {
            await ctx.close();
          }
        }
  return out;
}

/** In the page: the cube stands still on the incoming Book. A cube before #426 says so itself, a later one's face lies flat. */
const cubeRests = () => {
  if (document.querySelector('.cube[data-rest]')) return true;
  const to = document.querySelector('.cube [data-face=to]');
  return to?.style.opacity === '1' && to.style.transform === 'none' && !to.getAnimations().length;
};

/** The settled cube face against the curl that takes over from it: the px the Book's box moved. */
async function settle(browser, count) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const diff = await ctx.newPage();
  await diff.evaluate(`globalThis.bookMoved = ${bookMoved}`);
  // a Switch's two screenshots compared in a canvas, in CSS px: `where` has the page's own background, whatever its
  // colour, and the Book's place, which leaves out the Titles, the dots and the controls (#413)
  const compare = (a, b, where) =>
    diff.evaluate(
      async ([a, b, { colour, area }]) => {
        const canvas = (w, h) => new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
        const read = async (src) => {
          const img = new Image();
          img.src = `data:image/png;base64,${src}`;
          await img.decode();
          const c = canvas(img.width, img.height);
          c.drawImage(img, 0, 0);
          return c.getImageData(0, 0, img.width, img.height);
        };
        const paint = canvas(1, 1);
        paint.fillStyle = colour;
        paint.fillRect(0, 0, 1, 1);
        const background = [...paint.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        const px = area.map((v) => Math.round(v * 2)); // device px
        return { moved: globalThis.bookMoved(await read(a), await read(b), background, px) / 2 };
      },
      [a.toString('base64'), b.toString('base64'), where],
    );
  const place = () =>
    page.evaluate(() => {
      const r = document.querySelector('.book-view').getBoundingClientRect();
      // a little more than its box, which the Book fills from top to bottom
      return {
        colour: getComputedStyle(document.documentElement).backgroundColor,
        area: [r.left - 4, r.top - 4, r.right + 4, r.bottom + 4],
      };
    });

  const out = {};
  for (const locale of LOCALES) {
    await page.goto(`${URL}/${locale}${(await books(page))[0].replace(/^\/en/, '')}`);
    await wait(3000);
    // round the Shelf and back: every neighbouring pair, both ways; again for a pair whose cube face went to the viewer
    // while it was photographed (a Book already loaded takes over at once)
    for (let walk = 0; walk < WALKS; walk++)
      for (const { key, at, to } of shelfWalk(count)) {
        await page.keyboard.press(key);
        await page.waitForFunction(cubeRests, null, { polling: 'raf', timeout: 10_000 });
        const face = await page.screenshot();
        const caught = await page.evaluate(cubeRests);
        await page.waitForFunction(() => !document.querySelector('.cube'), null, { polling: 'raf', timeout: 10_000 });
        await wait(600);
        const pair = `${locale} ${at}→${to}`;
        if (caught && !out[pair]) out[pair] = await compare(face, await page.screenshot(), await place());
        await wait(800);
      }
  }
  await ctx.close();
  return out;
}

/**
 * The Opening on a first visit (#384): per run a fresh browser, so nothing is cached, not even the GPU's compiled
 * programs, which macOS keeps for the next browser too (`clearMetalCache`); through a throttled line (COLD_NET), the tap `TAPS` ms after
 * the Shelf's first byte, before it has hydrated or not. Then the same in that browser again: a second visit, warm.
 * First Book only: a first visit's cost is the site's, not one Book's.
 */
async function cold(paths, { runs = RUNS, sizes = Object.keys(SIZES), taps = TAPS } = {}) {
  const out = {}; // out[row] = { cold: [{ longest, stalls }], warm: [...] } per run
  const line = await throttle({ port: SLOW, target: PORT, ...COLD_NET });
  const path = paths[0].replace(/^\/en/, '');
  try {
    for (const size of sizes)
      for (const tap of taps)
        for (let run = 0, tries = 0; run < runs; run++) {
          clearMetalCache(chromium.executablePath());
          const browser = await chromium.launch({ headless: false, args: GPU });
          try {
            await fadeATitle(browser);
            const context = await browser.newContext(SIZES[size]);
            await context.addInitScript(recordOpening, FRAMES);
            const page = await context.newPage();
            for (const visit of ['cold', 'warm']) {
              await page.goto(`http://localhost:${SLOW}/en`, { waitUntil: 'commit' });
              const committed = Date.now();
              const cover = page.locator(`.shelf a[href$="${path}"]`).first();
              await cover.waitFor({ state: 'attached' });
              await wait(tap - (Date.now() - committed));
              // where it is now: before the styles are in, the Shelf is laid out elsewhere
              const box = await cover.boundingBox();
              const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
              await page.evaluate(() => (window.__tapped = true)); // gone with the document if the tap reloads it
              // sent as it is, at its time: a locator's click waits for the rising Cover to stand still
              await (size === 'phone' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
              const r = await openingGaps(page);
              ((out[`${size.padEnd(7)} tap ${tap / 1000} s`] ??= { cold: [], warm: [] })[visit] ??= []).push(r);
              await page.waitForURL(/\/books\//, { timeout: 20_000 });
            }
          } catch (e) {
            // a headed window closed under the run (by hand, or a crash): that run once more, from a fresh browser
            if (!/has been closed/.test(String(e)) || tries++) throw e;
            const row = out[`${size.padEnd(7)} tap ${tap / 1000} s`];
            for (const visit of ['cold', 'warm']) if (row?.[visit]?.length > run) row[visit].pop();
            run--;
          } finally {
            await browser.close();
          }
        }
  } finally {
    line.close();
  }
  return out;
}

/**
 * An init script: the rAF gaps from the Opening's View Transition on, a held tap's included, until `frames` frames
 * after it finishes (the Cover Turn, or a phone's Page 1 at rest), in `window.__opening`; and `rise`, the frames the first Cover's rise was drawn
 * in: one that jumps to its end, or never plays, has next to none.
 */
function recordOpening(frames) {
  const o = (window.__opening = { gaps: [], rise: 0, started: false, finished: false, done: false });
  let at;
  const rising = () => {
    const cover = document.querySelector('.shelf li');
    const now = cover && getComputedStyle(cover).opacity;
    if (now && at && now !== at) o.rise++;
    at = now;
    if (!o.started && performance.now() < 5000) requestAnimationFrame(rising);
  };
  requestAnimationFrame(rising);
  const start = Document.prototype.startViewTransition;
  if (!start) return;
  Document.prototype.startViewTransition = function (arg) {
    const t = start.call(this, arg);
    if (o.started || 'rehearsal' in document.documentElement.dataset) return t; // not the Shelf's own, unseen
    o.started = true;
    let last = performance.now();
    let after = 0;
    const frame = (now) => {
      o.gaps.push(now - last);
      last = now;
      if (o.finished) after++;
      if (after < frames) requestAnimationFrame(frame);
      else o.done = true;
    };
    requestAnimationFrame(frame);
    void t.finished.finally(() => (o.finished = true));
    return t;
  };
}

/** The Opening's gaps (`recordOpening`), or a reload: the document the tap was made on is gone, with no Opening. */
async function openingGaps(page) {
  for (const t0 = Date.now(); Date.now() - t0 < 20_000; await wait(100)) {
    // a reload destroys the context an evaluate runs in: try again on the new document
    const o = await page.evaluate(() => ({ ...window.__opening, tapped: !!window.__tapped })).catch(() => undefined);
    if (o?.done) return { ...summary(o.gaps), rise: o.rise };
    if (o && !o.tapped) return reloaded();
  }
  throw new Error('the Opening did not finish in 20 s');
}

/**
 * Has `browser` fade out a tab's long title once. The first one since the browser started stops every page for 0.2 s,
 * as its GPU program is built, and the Opening changes the title: a Visitor's browser has long shown one (#486).
 */
async function fadeATitle(browser) {
  const page = await browser.newPage();
  await page.goto(`data:text/html,<title>${'A title too long for its tab '.repeat(4)}</title>`);
  await page.bringToFront();
  await wait(700); // the tab strip is drawn, and the program built
  await page.close();
}

async function measure() {
  // headed, as the owner's trusted runs were: rAF timing in a headless window is not what the owner sees
  const browser = await chromium.launch({ headless: false, args: GPU });
  let paths;
  let warm;
  try {
    await fadeATitle(browser);
    const page = await browser.newPage();
    paths = await books(page);
    await page.close();
    warm = {
      motions: await motions(browser, paths),
      cubes: await cubes(browser, paths),
      settle: await settle(browser, paths.length),
    };
  } finally {
    await browser.close(); // before the first visits: no other test browser may run then (`clearMetalCache`)
  }
  return { ...warm, cold: await cold(paths) };
}

/** One first visit, and the second in its browser, to the built site in `site`: `cold`'s rows with one run each. */
const oneVisit = ({ site, env }, size, tap) =>
  served(site, env, async () => {
    const browser = await chromium.launch(); // closed before the visit: no other test browser may run then
    let paths;
    try {
      const page = await browser.newPage();
      paths = await books(page);
      await page.goto(`${URL}${paths[0]}`); // the new server has answered for both screens, as in the usual check
    } finally {
      await browser.close();
    }
    return cold(paths, { runs: 1, sizes: [size], taps: [tap] });
  });

/** Many first visits, the builds in `sites` (`{ before, after }`, each its `site` and `env`) taking turns; each run is printed as it ends. */
async function manyVisits(sites, { runs, sizes, taps }) {
  const out = { before: {}, after: {} };
  for (const size of sizes)
    for (const tap of taps)
      for (const { run, side } of turns(runs))
        for (const [row, visits] of Object.entries(await oneVisit(sites[side], size, tap))) {
          const all = (out[side][row] ??= { cold: [], warm: [] });
          for (const visit of ['cold', 'warm']) all[visit].push(...visits[visit]);
          // all its numbers, so a run that fails later loses none of them
          const got = (r) =>
            r.reload ? 'reload' : `longest ${r.longest} ms, ${r.stalls} frames > ${STALL} ms, rise ${r.rise} frames`;
          console.log(
            `  ${row}  run ${run} of ${runs}, ${side === 'before' ? 'base' : 'this'}: ${got(visits.cold[0])} | second visit: ${got(visits.warm[0])}`,
          );
        }
  return out;
}

async function main() {
  const head =
    sh('git', ['rev-parse', '--short', 'HEAD'], SITE) + (sh('git', ['status', '--porcelain'], SITE) ? '+changes' : '');
  const base = sh('git', ['rev-parse', '--short', BASE], SITE);
  const tree = mkdtempSync(join(tmpdir(), 'frames-check-'));
  const baseSite = join(tree, 'apps/site');
  let before;
  let many;
  try {
    sh('git', ['worktree', 'add', '--detach', tree, BASE], SITE);
    BUILD.assertBuildable(baseSite, `${BASE} (${base})`);
    console.log(`Building ${MANY ? '' : 'and measuring '}${BASE} (${base}), ${BUILD.name}…`);
    execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], {
      cwd: tree,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    build(baseSite, baseEnv);
    if (MANY) {
      console.log(`Building this checkout (${head})…`);
      build(SITE, env);
      const started = Date.now();
      many = await manyVisits({ before: { site: baseSite, env: baseEnv }, after: { site: SITE, env } }, MANY);
      console.log(`The visits took ${Math.round((Date.now() - started) / 60_000)} min, without the builds.`);
    } else before = await served(baseSite, baseEnv, measure);
  } finally {
    sh('git', ['worktree', 'remove', '--force', tree], SITE);
    rmSync(tree, { recursive: true, force: true });
  }
  if (many) return firstVisits(many.before, many.after, { base, head, build: BUILD.name });
  console.log(`Building and measuring this checkout (${head})…`);
  build(SITE, env);
  return report(before, await served(SITE, env, measure), { base, head, build: BUILD.name });
}

try {
  const { lines, exitCode } = await main();
  for (const line of lines) console.log(line);
  process.exitCode = exitCode;
} catch (e) {
  console.error(nameless(String(e?.stack ?? e))); // a browser error names the Book it waited for
  process.exitCode = 1;
}
