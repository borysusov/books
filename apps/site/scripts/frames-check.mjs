// `pnpm frames:check [base]` (#273): the Opening's frame gaps and the px a Book moves after a Switch settles, on the
// real Books (BOOKS_STORE), for this checkout and for `base` (default origin/main), side by side. Each is a production
// build served on one port, one at a time. It prints numbers only, and Books by Shelf position: never a slug or a Title.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { booksStore } from './books-store.mjs';

const { chromium } = createRequire(import.meta.url)('@playwright/test');
const SITE = resolve(import.meta.dirname, '..');
const PORT = Number(process.env.FRAMES_PORT ?? 3456);
const URL = `http://localhost:${PORT}`;
const BASE = process.argv[2] ?? 'origin/main';
const RUNS = 3; // Openings per Book and size: one stall can be chance, the same one three times is not
const STALL = 25; // ms: a rAF gap longer than this is a dropped frame the eye sees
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

/** Builds the site in `site`, serves it on PORT, runs `measure`, stops the server. */
async function served(site, measure) {
  execFileSync('pnpm', ['exec', 'next', 'build'], { cwd: site, env, stdio: ['ignore', 'ignore', 'inherit'] });
  const server = spawn('pnpm', ['exec', 'next', 'start', '-p', String(PORT)], {
    cwd: site,
    env,
    stdio: 'ignore',
    detached: true,
  });
  try {
    for (let i = 0; ; i++) {
      if (
        await fetch(`${URL}/en`).then(
          (r) => r.ok,
          () => false,
        )
      )
        break;
      if (i > 120) throw new Error(`no server on ${URL}`);
      await wait(500);
    }
    return await measure();
  } finally {
    process.kill(-server.pid); // the whole group: pnpm and next
  }
}

/** The Book screen paths in Shelf order, read from the Shelf's links. */
async function books(page) {
  await page.goto(`${URL}/en`);
  const hrefs = await page.locator('a[href*="/books/"]').evaluateAll((as) => as.map((a) => new URL(a.href).pathname));
  return [...new Set(hrefs)];
}

/** rAF gaps across the Opening (a tap on a Shelf Cover), RUNS per Book: [{ longest, stalls }] per Book per size. */
async function opening(browser, paths) {
  const sizes = {
    desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
  };
  const out = {};
  for (const [size, options] of Object.entries(sizes)) {
    out[size] = [];
    for (const path of paths) {
      const runs = [];
      for (let run = 0; run < RUNS; run++) {
        const ctx = await browser.newContext(options);
        const page = await ctx.newPage();
        await page.goto(`${URL}/en`);
        await wait(3000); // the Shelf idle, its preload in, as a Visitor looks before a tap
        // the recorder lives on the Shelf's window, which the client-side navigation keeps
        await page.evaluate(() => {
          window.__gaps = [];
          let last = performance.now();
          const frame = (t) => {
            window.__gaps.push(t - last);
            last = t;
            if (window.__gaps.length < 60) requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
        const cover = page.locator(`a[href$="${path.replace(/^\/en/, '')}"]`).first();
        await (size === 'phone' ? cover.tap() : cover.click());
        await page.waitForFunction(() => window.__gaps.length >= 60, null, { timeout: 10_000 });
        const gaps = await page.evaluate(() => window.__gaps);
        runs.push({ longest: Math.round(Math.max(...gaps)), stalls: gaps.filter((g) => g > STALL).length });
        await ctx.close();
      }
      out[size].push(runs);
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
    const keys = [...Array(count - 1).fill('ArrowDown'), ...Array(count - 1).fill('ArrowUp')];
    let at = 1;
    for (const key of keys) {
      const to = key === 'ArrowDown' ? at + 1 : at - 1;
      await page.keyboard.press(key);
      await page.waitForFunction(() => document.querySelector('.cube')?.hasAttribute('data-rest'), null, {
        polling: 'raf',
        timeout: 10_000,
      });
      const face = await page.screenshot();
      await page.waitForFunction(() => !document.querySelector('.cube'), null, { polling: 'raf', timeout: 10_000 });
      await wait(600);
      out[`${locale} ${at}→${to}`] = await compare(face, await page.screenshot());
      at = to;
      await wait(800);
    }
  }
  await ctx.close();
  return out;
}

async function measure() {
  // headed, as the owner's trusted runs were: rAF timing in a headless window is not what the owner sees
  const browser = await chromium.launch({ headless: false, args: GPU });
  try {
    const page = await browser.newPage();
    const paths = await books(page);
    await page.close();
    return { opening: await opening(browser, paths), settle: await settle(browser, paths.length) };
  } finally {
    await browser.close();
  }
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
console.log(`Building and measuring this checkout (${head})…`);
const after = await served(SITE, measure);

const runs = (rs, key) => rs.map((r) => r[key]).join(' ');
const median = (rs, key) => rs.map((r) => r[key]).sort((a, b) => a - b)[rs.length >> 1];
// one run of three can catch a stray slow frame on either build, so the median runs are compared: between two builds
// of the same code they differed by up to 8 ms, and a 50 ms task in the grow raised them by 16 ms or more (#273)
const worse = (a, b) => (b > a ? '  ← worse' : '');
console.log(`\nOpening: rAF gaps over its first 60 frames, ${RUNS} runs per Book (${base} | ${head})`);
for (const size of Object.keys(before.opening))
  before.opening[size].forEach((rs, i) => {
    const as = after.opening[size][i];
    const flag =
      worse(median(rs, 'longest') + 12, median(as, 'longest')) || worse(median(rs, 'stalls') + 1, median(as, 'stalls'));
    console.log(
      `  ${size.padEnd(7)} Book ${i + 1}  longest ms ${runs(rs, 'longest').padEnd(12)} | ${runs(as, 'longest').padEnd(12)}  frames > ${STALL} ms ${runs(rs, 'stalls').padEnd(6)} | ${runs(as, 'stalls')}${flag}`,
    );
  });
console.log(
  `\nSwitch: the settled cube face against the curl that takes over, desktop (${base} | ${head}); pass = 0 px`,
);
for (const [step, b] of Object.entries(before.settle)) {
  const a = after.settle[step] ?? { moved: NaN, changed: NaN };
  console.log(
    `  ${step.padEnd(8)} Book moved px ${String(b.moved).padEnd(4)} | ${String(a.moved).padEnd(4)}  pixels changed ${String(b.changed).padEnd(7)} | ${a.changed}${worse(b.moved, a.moved)}`,
  );
}
