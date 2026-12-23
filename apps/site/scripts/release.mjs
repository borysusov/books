// `pnpm release` (ADR-0010, #365): builds the Release, the public site as plain files in apps/site/out, from the
// published Books in BOOKS_STORE, and deploys it as an assets-only Cloudflare Worker with `cf deploy` (#381), which
// reads cloudflare.config.ts. `--build-only` stops after the build (e2e serves it with
// scripts/static-serve.mjs). Never run on CI: the real Books stay here.
import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { firstVisitScript } from '../src/i18n/negotiate.ts';
import { booksStore } from './books-store.mjs';

export const SITE = resolve(import.meta.dirname, '..');
export const OUT = join(SITE, 'out');
const SITE_URL = 'https://gotopole.by'; // docs/plan.md, "Deploy": the bare domain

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
}

/** `cf auth whoami --json`'s answer: signed in only if it says so in JSON. */
const signedIn = (whoami) => {
  try {
    return JSON.parse(whoami).authenticated === true;
  } catch {
    return false;
  }
};

/**
 * Deploys OUT with the project's pinned `cf` (a dev dependency, docs/plan.md, Versions), or says why not: `cf` is not
 * signed in to Cloudflare until the owner's setup (#377). `run` is `execFileSync`.
 */
export function upload(run) {
  // nothing about the Release leaves this machine but the upload itself
  const options = { cwd: SITE, env: { ...process.env, CF_SEND_TELEMETRY: 'false' } };
  // `--json` prints only the JSON on stdout, signed in or not
  const whoami = run('pnpm', ['exec', 'cf', 'auth', 'whoami', '--json'], { ...options, encoding: 'utf8' });
  if (!signedIn(whoami)) {
    console.error(
      'The Release is built in apps/site/out, but not uploaded: cf is not signed in to Cloudflare (#377). ' +
        'Once the owner has run `pnpm exec cf auth login` in apps/site, run `pnpm release` again.',
    );
    return false;
  }
  run('pnpm', ['exec', 'cf', 'deploy', OUT], { ...options, stdio: 'inherit' });
  return true;
}

if (import.meta.main) {
  const { execFileSync } = await import('node:child_process');
  const buildOnly = process.argv.includes('--build-only');
  // a Release never ships the pseudo-language, even if .env.local turns it on; e2e (`--build-only`) passes it on
  const env = buildOnly ? process.env : { ...process.env, NEXT_PUBLIC_PSEUDO_LOCALE: '' };
  build(resolve(SITE, booksStore()), execFileSync, { env });
  if (!buildOnly && !upload(execFileSync)) process.exitCode = 1;
}
