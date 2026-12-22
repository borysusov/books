// `pnpm frames:check [base]` (#273, #288, #307, #384): the frame gaps of the Opening (also on a throttled first
// visit), the Cover Turn and Page Turns forward
// and back, and the Switch cube between every neighbouring pair of Books, and the px a Book moves after a Switch settles, on the real Books (BOOKS_STORE), for this checkout and for
// `base` (default origin/main), side by side. Each is a production build served on one port, one at a time. It prints
// numbers only, and Books by Shelf position: never a slug or a Title. FRAMES_RELEASE=1 measures this checkout's release
// build instead (`pnpm release`, plain files served by Workers static assets' rules, #365, #381) against `base`'s server build.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { booksStore } from './books-store.mjs';
import { clearMetalCache } from './metal-cache.mjs';
import { COLD_FRAMES, COLD_NET, FRAMES, PAGE_TURNS, reloaded, report, RUNS } from './frames-report.mjs';
import { summary } from './regression.mjs';
import { shelfWalk } from './shelf-walk.mjs';
import { throttle } from './throttle.mjs';

const { chromium } = createRequire(import.meta.url)('@playwright/test');
const SITE = resolve(import.meta.dirname, '..');
const PORT = Number(process.env.FRAMES_PORT ?? 3456);
const URL = `http://localhost:${PORT}`;
const BASE = process.argv[2] ?? 'origin/main';
const RELEASE = !!process.env.FRAMES_RELEASE;
const ONLY = process.env.FRAMES_ONLY;
const SLOW = PORT + 1; // the throttled line in front of the server, for the first visit's Opening (#384)
const TAPS = [500, 3000]; // ms from the Shelf's first byte to the tap: a quick one, and one after a look
const TURN_SETTLE = 1000; // ms after a Turn's counter moves before the next: its spring at rest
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

/** Whether a server answers on PORT. */
const up = () =>
  fetch(`${URL}/en`).then(
    (r) => r.ok,
    () => false,
  );

/** Builds the site in `site` (its release build with `release`), serves it on PORT, runs `measure`, stops the server. */
async function served(site, measure, release = false) {
  const [build, start] = release
    ? [
        ['node', ['scripts/release.mjs', '--build-only']],
        ['node', ['scripts/static-serve.mjs', 'out', String(PORT), '--compress']],
      ]
    : [
        ['pnpm', ['exec', 'next', 'build']],
        ['pnpm', ['exec', 'next', 'start', '-p', String(PORT)]],
      ];
  execFileSync(...build, { cwd: site, env, stdio: ['ignore', 'ignore', 'inherit'] });
  // another checkout's server there would answer for this build, and be measured as it
  if (await up()) throw new Error(`something already serves ${URL}: wait for it to end, or set FRAMES_PORT`);
  const server = spawn(...start, {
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
    if (server.exitCode === null) process.kill(-server.pid); // the whole group: pnpm and next
  }
}

/** The Book screen paths in Shelf order, read from the Shelf's links. */
async function books(page) {
  await page.goto(`${URL}/en`);
  const hrefs = await page.locator('a[href*="/books/"]').evaluateAll((as) => as.map((a) => new URL(a.href).pathname));
  return [...new Set(hrefs)];
}

const SIZES = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};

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

/** Several Turns one way as one run: the longest gap of any, and their frames over 25 ms added up. */
const joined = (rs) => ({
  longest: Math.max(...rs.map((r) => r.longest)),
  stalls: rs.reduce((n, r) => n + r.stalls, 0),
});

/** The Opening: a tap on a Shelf Cover. */
async function opening(page, path, size) {
  await page.goto(`${URL}/en`);
  await wait(3000); // the Shelf idle, its preload in, as a Visitor looks before a tap
  const cover = page.locator(`a[href$="${path.replace(/^\/en/, '')}"]`).first();
  return { opening: await gaps(page, () => (size === 'phone' ? cover.tap() : cover.click())) };
}

/** The Turns on a directly visited Book (closed, the Cover not yet Turned): the Cover Turn, then Page Turns. */
async function turns(page, path) {
  await page.goto(`${URL}${path}`);
  await page.locator('.book-counter:visible').filter({ hasText: '1 /' }).waitFor({ timeout: 10_000 });
  await wait(2000); // hydrated and idle, its first Pages in, as a Visitor looks before the first Turn
  const counter = page.locator('.book-counter:visible span[aria-hidden]');
  // a Turn counts only once the counter moved, and the next one waits for it to settle: a key during a Turn's spring
  // can be dropped, and a run that measured a still Book would pass any change
  const turn = async (key) => {
    const at = await counter.textContent();
    const r = await gaps(page, () => page.keyboard.press(key));
    await counter.filter({ hasNotText: new RegExp(`^\\s*${at.trim()}\\s*$`) }).waitFor({ timeout: 10_000 });
    await wait(TURN_SETTLE);
    return r;
  };
  const cover = await turn('ArrowRight');
  const forward = [];
  for (let i = 0; i < PAGE_TURNS; i++) forward.push(await turn('ArrowRight'));
  const back = [];
  for (let i = 0; i < PAGE_TURNS; i++) back.push(await turn('ArrowLeft'));
  return { cover, forward: joined(forward), back: joined(back) };
}

/** The Switch cube: down the Shelf from the first Book to the last, then back up, each Switch's gaps by its pair. */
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

/** The Switch cube's rAF gaps, RUNS per neighbouring pair and size, each run in a fresh context. */
async function cubes(browser, paths) {
  const out = {}; // out[size][pair] = [{ longest, stalls }] per run
  for (const [size, options] of Object.entries(SIZES))
    for (let run = 0; run < RUNS; run++) {
      const ctx = await browser.newContext(options);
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
        for (const play of [opening, turns]) {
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

/** The settled cube face against the curl that takes over from it: the px the Book's box moved and pixels changed. */
async function settle(browser, count) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const diff = await ctx.newPage();
  // a Switch's two screenshots compared in a canvas: the box of non-white pixels between the top bar and the bottom
  // controls, as the trusted script cropped it (CSS px 120 to 750), and the pixels that differ by more than 40
  const compare = (a, b) =>
    diff.evaluate(
      async ([a, b]) => {
        const read = async (src) => {
          const img = new Image();
          img.src = `data:image/png;base64,${src}`;
          await img.decode();
          const c = new OffscreenCanvas(img.width, img.height).getContext('2d');
          c.drawImage(img, 0, 0);
          return c.getImageData(0, 0, img.width, img.height);
        };
        const [A, B] = [await read(a), await read(b)];
        const box = ({ data, width }) => {
          const b = [Infinity, Infinity, -1, -1];
          for (let y = 240; y < 1500; y++)
            for (let x = 0; x < width; x++) {
              const i = (y * width + x) * 4;
              if ((765 - data[i] - data[i + 1] - data[i + 2]) / 3 <= 8) continue;
              b[0] = Math.min(b[0], x);
              b[1] = Math.min(b[1], y);
              b[2] = Math.max(b[2], x);
              b[3] = Math.max(b[3], y);
            }
          return b;
        };
        const moved = box(A).map((v, i) => box(B)[i] - v);
        let changed = 0;
        for (let i = 0; i < A.data.length; i += 4) {
          const d =
            (Math.abs(A.data[i] - B.data[i]) +
              Math.abs(A.data[i + 1] - B.data[i + 1]) +
              Math.abs(A.data[i + 2] - B.data[i + 2])) /
            3;
          if (d > 40) changed++;
        }
        return { moved: Math.max(...moved.map(Math.abs)) / 2, changed }; // device px → CSS px
      },
      [a.toString('base64'), b.toString('base64')],
    );

  const out = {};
  for (const locale of LOCALES) {
    await page.goto(`${URL}/${locale}${(await books(page))[0].replace(/^\/en/, '')}`);
    await wait(3000);
    // down the Shelf to the last Book, then back up to the first: every neighbouring pair, both ways
    for (const { key, at, to } of shelfWalk(count)) {
      await page.keyboard.press(key);
      await page.waitForFunction(() => document.querySelector('.cube')?.hasAttribute('data-rest'), null, {
        polling: 'raf',
        timeout: 10_000,
      });
      const face = await page.screenshot();
      await page.waitForFunction(() => !document.querySelector('.cube'), null, { polling: 'raf', timeout: 10_000 });
      await wait(600);
      out[`${locale} ${at}→${to}`] = await compare(face, await page.screenshot());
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
async function cold(paths) {
  const out = {}; // out[row] = { cold: [{ longest, stalls }], warm: [...] } per run
  const line = await throttle({ port: SLOW, target: PORT, ...COLD_NET });
  const path = paths[0].replace(/^\/en/, '');
  try {
    for (const [size, options] of Object.entries(SIZES))
      for (const tap of TAPS)
        for (let run = 0, tries = 0; run < RUNS; run++) {
          clearMetalCache(chromium.executablePath());
          const browser = await chromium.launch({ headless: false, args: GPU });
          try {
            const context = await browser.newContext(options);
            await context.addInitScript(recordOpening, COLD_FRAMES);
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
 * after it finishes (the Cover Turn), in `window.__opening`; and `rise`, the frames the first Cover's rise was drawn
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

async function measure() {
  // headed, as the owner's trusted runs were: rAF timing in a headless window is not what the owner sees
  const browser = await chromium.launch({ headless: false, args: GPU });
  let paths;
  let warm = {};
  try {
    const page = await browser.newPage();
    paths = await books(page);
    await page.close();
    // FRAMES_ONLY=cold: the first visit's Opening alone, on both sides
    if (ONLY !== 'cold')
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

const head =
  sh('git', ['rev-parse', '--short', 'HEAD'], SITE) + (sh('git', ['status', '--porcelain'], SITE) ? '+changes' : '');
const base = sh('git', ['rev-parse', '--short', BASE], SITE);
const tree = mkdtempSync(join(tmpdir(), 'frames-check-'));
let before;
try {
  console.log(`Building and measuring ${BASE} (${base})…`);
  sh('git', ['worktree', 'add', '--detach', tree, BASE], SITE);
  execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], {
    cwd: tree,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  before = await served(join(tree, 'apps/site'), measure);
} finally {
  sh('git', ['worktree', 'remove', '--force', tree], SITE);
  rmSync(tree, { recursive: true, force: true });
}
console.log(`Building and measuring this checkout (${head}${RELEASE ? ', release build' : ''})…`);
const after = await served(SITE, measure, RELEASE);

const { lines, exitCode } = report(before, after, { base, head });
for (const line of lines) console.log(line);
process.exitCode = exitCode;
