// `pnpm frames:check [base]` (#273, #288, #307): the frame gaps of the Opening, the Cover Turn and Page Turns forward
// and back, and the Switch cube between every neighbouring pair of Books, and the px a Book moves after a Switch settles, on the real Books (BOOKS_STORE), for this checkout and for
// `base` (default origin/main), side by side. Each is a production build served on one port, one at a time. It prints
// numbers only, and Books by Shelf position: never a slug or a Title.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { booksStore } from './books-store.mjs';
import { regressed, throttled } from './regression.mjs';

const { chromium } = createRequire(import.meta.url)('@playwright/test');
const SITE = resolve(import.meta.dirname, '..');
const PORT = Number(process.env.FRAMES_PORT ?? 3456);
const URL = `http://localhost:${PORT}`;
const BASE = process.argv[2] ?? 'origin/main';
const RUNS = 3; // runs of each motion per Book and size: one stall can be chance, the same one three times is not
const PAGE_TURNS = 2; // forward, then as many back: a short run of each, after the Cover Turn
const TURN_SETTLE = 1500; // ms after a Turn's counter moves before the next: its spring at rest
const FRAMES = 60; // rAF gaps one run of a motion records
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
  const gs = await page.evaluate(() => window.__gaps);
  return { longest: Math.round(Math.max(...gs)), stalls: gs.filter((g) => g > STALL).length };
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
  const keys = [...Array(paths.length - 1).fill('ArrowDown'), ...Array(paths.length - 1).fill('ArrowUp')];
  const out = {};
  let at = 1;
  for (const key of keys) {
    const to = key === 'ArrowDown' ? at + 1 : at - 1;
    out[`${at}→${to}`] = await gaps(page, () => page.keyboard.press(key));
    await page.waitForFunction(() => !document.querySelector('.cube'), null, { timeout: 10_000 });
    await wait(TURN_SETTLE); // the curl in place and idle before the next Switch
    at = to;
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
    return {
      motions: await motions(browser, paths),
      cubes: await cubes(browser, paths),
      settle: await settle(browser, paths.length),
    };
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
const worse = (a, b) => (b > a ? '  ← worse' : '');
const MOTIONS = {
  opening: 'Opening: a tap on a Shelf Cover',
  cover: 'Cover Turn: ArrowRight on a closed Book',
  forward: `Page Turns forward: ${PAGE_TURNS} ArrowRight after the Cover Turn, the longest gap of any and their frames added`,
  back: `Page Turns back: ${PAGE_TURNS} ArrowLeft after those, the longest gap of any and their frames added`,
};
const recorded = (motion) => (motion === 'forward' || motion === 'back' ? FRAMES * PAGE_TURNS : FRAMES);
// every compared row: a title, then per size the rows' labels and runs, and the frames one run recorded
const sections = [
  ...Object.entries(MOTIONS).map(([motion, title]) => ({
    title: `${title}; rAF gaps over ${recorded(motion)} frames, ${RUNS} runs per Book`,
    frames: recorded(motion),
    rows: Object.entries(before.motions[motion]).flatMap(([size, books]) =>
      books.map((rs, i) => ({
        label: `${size.padEnd(7)} Book ${i + 1}`,
        main: rs,
        branch: after.motions[motion][size][i],
      })),
    ),
  })),
  {
    title: `Switch cube: ArrowDown down the Shelf, then ArrowUp back; rAF gaps over ${FRAMES} frames, ${RUNS} runs per pair`,
    frames: FRAMES,
    rows: Object.entries(before.cubes).flatMap(([size, pairs]) =>
      Object.entries(pairs).map(([pair, rs]) => ({
        label: `${size.padEnd(7)} Books ${pair}`,
        main: rs,
        branch: after.cubes[size]?.[pair] ?? [],
      })),
    ),
  },
];

// ADR-0009: when `main` itself drops most frames, the Mac was throttled or busy, and no comparison counts
const busy = sections.flatMap(({ title, frames, rows }) =>
  rows.filter((r) => throttled(r.main, frames)).map((r) => ({ title, frames, ...r })),
);
if (busy.length) {
  console.log(
    `\nThe Mac was throttled or busy: ${base}'s median run dropped most frames, so these numbers don't count.`,
  );
  for (const { title, frames, label, main } of busy)
    console.log(`  ${title.split(':')[0]}  ${label}  frames > ${STALL} ms of ${frames}: ${runs(main, 'stalls')}`);
  console.log('Run it again with nothing else building.');
  process.exit(1);
}

for (const { title, rows } of sections) {
  console.log(`\n${title} (${base} | ${head})`);
  for (const { label, main: rs, branch: as } of rows)
    console.log(
      `  ${label}  longest ms ${runs(rs, 'longest').padEnd(12)} | ${runs(as, 'longest').padEnd(12)}  frames > ${STALL} ms ${runs(rs, 'stalls').padEnd(6)} | ${runs(as, 'stalls')}${as.length && regressed(rs, as) ? '  ← worse' : ''}`,
    );
}
console.log(
  `\nSwitch: the settled cube face against the curl that takes over, desktop (${base} | ${head}); pass = 0 px`,
);
for (const [step, b] of Object.entries(before.settle)) {
  const a = after.settle[step] ?? { moved: NaN, changed: NaN };
  console.log(
    `  ${step.padEnd(8)} Book moved px ${String(b.moved).padEnd(4)} | ${String(a.moved).padEnd(4)}  pixels changed ${String(b.changed).padEnd(7)} | ${a.changed}${worse(b.moved, a.moved)}`,
  );
}
