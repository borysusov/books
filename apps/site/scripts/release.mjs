// `pnpm release` (ADR-0010, #365): builds the Release, the public site as plain files in apps/site/out, from the
// published Books in BOOKS_STORE, and uploads it to Cloudflare Pages with wrangler. `--build-only` stops after the
// build (e2e and `frames:check` serve it with scripts/static-serve.mjs). Never run on CI: the real Books stay here.
import { cpSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { firstVisitScript } from '../src/i18n/negotiate.ts';
import { booksStore, envLocal } from './books-store.mjs';

const SITE = resolve(import.meta.dirname, '..');
export const OUT = join(SITE, 'out');
// pinned like every tool (docs/plan.md, Versions); run with `pnpm dlx`, so it is not a dependency
const WRANGLER = 'wrangler@4.176.2';
const SITE_URL = 'https://gotopole.by'; // docs/plan.md, "Deploy": the bare domain

/** `/`: a white page whose first script goes to the Site language `negotiate` picks; nothing shows first. */
export const firstVisitPage = () =>
  `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<script>${firstVisitScript()}</script>` +
  `<noscript><meta http-equiv="refresh" content="0; url=/en"></noscript></head><body></body></html>\n`;

/**
 * Cloudflare Pages' `_headers`: files whose names change with their content stay in the browser's cache, as the server
 * build's Web copies do. Pages' default (`max-age=0, must-revalidate`) asks again for every one, and on a slow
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

/** Uploads OUT to the Cloudflare Pages project, or says why not: none is set up until #377. */
export function upload(project, run) {
  if (!project) {
    console.error(
      'The Release is built in apps/site/out, but not uploaded: no Cloudflare Pages project is set up (#377). ' +
        'Once it is, put CLOUDFLARE_PAGES_PROJECT=<its name> in apps/site/.env.local and run `pnpm release` again.',
    );
    return false;
  }
  run('pnpm', ['dlx', WRANGLER, 'pages', 'deploy', OUT, '--project-name', project, '--branch', 'main'], {
    cwd: SITE,
    stdio: 'inherit',
  });
  return true;
}

if (import.meta.main) {
  const { execFileSync } = await import('node:child_process');
  const buildOnly = process.argv.includes('--build-only');
  // a Release never ships the pseudo-language, even if .env.local turns it on; e2e (`--build-only`) passes it on
  const env = buildOnly ? process.env : { ...process.env, NEXT_PUBLIC_PSEUDO_LOCALE: '' };
  build(resolve(SITE, booksStore()), execFileSync, { env });
  if (!buildOnly && !upload(envLocal('CLOUDFLARE_PAGES_PROJECT'), execFileSync)) process.exitCode = 1;
}
