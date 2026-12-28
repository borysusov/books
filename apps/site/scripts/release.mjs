// `pnpm release` (ADR-0010, #365): builds the Release, the public site as plain files in apps/site/out, from the
// published Books in BOOKS_STORE, and deploys it as an assets-only Cloudflare Worker with `cf deploy` (#381), which
// reads cloudflare.config.ts. Between the two it opens the finished build in a browser, and uploads nothing if a Book or
// its contact address is missing (#503, finished-build.mjs). `--build-only` stops after the build (e2e and
// `frames:check` serve it with scripts/static-serve.mjs). CI runs only `--build-only`, on the placeholder store (#380): the real Books stay here.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { firstVisitScript } from '../src/i18n/negotiate.ts';
import { booksStore, contactEmail } from './books-store.mjs';

export const SITE = resolve(import.meta.dirname, '..');
export const OUT = join(SITE, 'out');
export const SITE_URL = 'https://gotopole.by'; // docs/plan.md, "Deploy": the bare domain

/** `/`: a page in the site's background (`--background` in packages/ui) whose first script goes to the Site language `negotiate` picks; nothing shows first. */
export const firstVisitPage = () =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<style>html{background:#ffd8dc}</style><script>${firstVisitScript()}</script>` +
  `<noscript><meta http-equiv="refresh" content="0; url=/en"></noscript></head><body></body></html>\n`;

/**
 * Workers static assets' `_headers`: files whose names change with their content stay in the browser's cache, as the
 * server build's Web copies do. Workers' default (`max-age=0, must-revalidate`) asks again for every one, and on a slow
 * connection a tap then waits for the Shelf's preloaded Pages and the route's code once more (#365).
 */
export const HEADERS = ['/_next/static/*', '/books/*']
  .map((path) => `${path}\n  Cache-Control: public, max-age=31536000, immutable\n`)
  .join('');

/** The list of a Release's own code files, which the next Release reads from the live site (`carry`, #453). */
const FILES = 'release.json';
const CODE = '_next/static';

/** Exports the site from `store` into `out` with Next's release build, adds `/`, `_headers` and the public Web copies. */
export function build(store, run, { env = process.env, out = OUT } = {}) {
  if (store === 'r2' || !existsSync(join(store, 'public/books')))
    throw new Error(`BOOKS_STORE must be a local store folder with public/books; it is ${store}.`);
  rmSync(out, { recursive: true, force: true });
  run('pnpm', ['exec', 'next', 'build'], {
    cwd: SITE,
    stdio: 'inherit',
    env: { ...env, RELEASE: '1', BOOKS_STORE: store, SITE_URL: env.SITE_URL ?? SITE_URL },
  });
  writeFileSync(join(out, 'index.html'), firstVisitPage());
  writeFileSync(join(out, '_headers'), HEADERS);
  // the paths the manifest names, `/books/<slug>/<hash>-<w>.<ext>`; the seed keeps only what the published Books use
  cpSync(join(store, 'public/books'), join(out, 'books'), { recursive: true });
  const code = existsSync(join(out, CODE))
    ? readdirSync(join(out, CODE), { recursive: true, withFileTypes: true })
    : [];
  const files = code.filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(out.length + 1));
  writeFileSync(join(out, FILES), JSON.stringify(files.sort()));
}

/**
 * Adds the live Release's own code files to `out`: a page opened before this Release still finds its code (#453). Only
 * that one's, which its FILES lists, so older ones are dropped. A path outside CODE is never written. Returns how many.
 */
export async function carry({ out = OUT, from = SITE_URL, get = fetch } = {}) {
  const list = await get(`${from}/${FILES}`);
  if (!list.ok) throw new Error(`${from}/${FILES} answered ${list.status}`);
  const files = (await list.json()).filter((f) => f.startsWith(`${CODE}/`) && !f.split('/').includes('..'));
  let carried = 0;
  const left = files.filter((f) => !existsSync(join(out, f)));
  const next = async () => {
    for (let f = left.pop(); f; f = left.pop()) {
      const file = await get(`${from}/${f}`);
      if (!file.ok) throw new Error(`${from}/${f} answered ${file.status}`);
      mkdirSync(dirname(join(out, f)), { recursive: true });
      writeFileSync(join(out, f), Buffer.from(await file.arrayBuffer()));
      carried++;
    }
  };
  await Promise.all(Array.from({ length: 8 }, next));
  return carried;
}

/** What the pages ask for: files whose names change with their content. All else in a Release is pages and lists. */
const ASKED_FOR = [`${CODE}/`, 'books/', '_headers'];

/**
 * A copy of the finished Release `out` with the live site's pages in place of its own; returns the folder. It goes live
 * first: for up to a minute some of Cloudflare's servers have a Release and others do not, and a new page asking one of
 * those for its code would get "not found", which Chrome keeps for a year, past a reload too (#453, ADR-0010).
 */
export async function withLivePages({ out = OUT, from = SITE_URL, get = fetch } = {}) {
  const first = join(mkdtempSync(join(tmpdir(), 'books-release-')), 'out');
  cpSync(out, first, { recursive: true });
  const files = readdirSync(first, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  const pages = files
    .map((f) => join(f.parentPath, f.name))
    .filter((f) => {
      const path = f.slice(first.length + 1);
      return !ASKED_FOR.some((start) => path.startsWith(start));
    });
  await Promise.all(
    pages.map(async (page) => {
      const live = await get(`${from}/${page.slice(first.length + 1)}`);
      if (live.ok) writeFileSync(page, Buffer.from(await live.arrayBuffer())); // else a new page, which none links to yet
    }),
  );
  return first;
}

/** Deploys `out` with the project's pinned `cf` (a dev dependency, docs/plan.md, Versions). `run` is `execFileSync`. */
export function upload(run, out = OUT) {
  // nothing about the Release leaves this machine but the upload itself
  const env = { ...process.env, CF_SEND_TELEMETRY: 'false' };
  run('pnpm', ['exec', 'cf', 'deploy', out], { cwd: SITE, env, stdio: 'inherit' });
}

/**
 * `pnpm release`: builds, brings the live code files, checks that folder and uploads that same folder (#503), its files a
 * minute before its pages. `check` throws when a Visitor would miss something, and then nothing is uploaded.
 */
export async function release({
  run,
  check,
  buildOnly = false,
  bring = carry,
  filesFirst = withLivePages,
  everywhere = () => wait(60_000),
  out = OUT,
}) {
  const [store, email] = [resolve(SITE, booksStore()), contactEmail()];
  const env = { ...process.env, CONTACT_EMAIL: email };
  if (!buildOnly) {
    // the made-up address of .env.example and the tests would pass the check, as the build has it too
    if (/@example\.\w+$/.test(email)) throw new Error('CONTACT_EMAIL is a made-up address: set the real one.');
    // a Release never ships the pseudo-language, even if .env.local turns it on; e2e (`--build-only`) passes it on
    env.NEXT_PUBLIC_PSEUDO_LOCALE = '';
    env.PUBLIC_FILES_URL = ''; // its pictures are its own files
  }
  build(store, run, { env, out });
  if (buildOnly) return;
  console.log(`Code files kept from the live Release: ${await bring({ out })}`);
  await check({ out, store, email });
  upload(run, await filesFirst({ out }));
  console.log('The new files are up. In a minute, once every server has them, the new pages follow.');
  await everywhere();
  upload(run, out);
}

if (import.meta.main) {
  const { execFileSync } = await import('node:child_process');
  const buildOnly = process.argv.includes('--build-only');
  // a browser and the store's code, which `--build-only` needs none of
  const check = async (build) => (await import('./finished-build.mjs')).checkBuild(build);
  await release({ run: execFileSync, check, buildOnly });
}
