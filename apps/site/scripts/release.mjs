// `pnpm release` (ADR-0010, #365): builds the Release, the public site as plain files in apps/site/out, from the
// published Books in BOOKS_STORE, and deploys it as an assets-only Cloudflare Worker with `cf deploy` (#381), which
// reads cloudflare.config.ts. Between the two it opens the finished build in a browser, and uploads nothing if a Book or
// its contact address is missing (#503, finished-build.mjs). `--build-only` stops after the build (e2e and
// `frames:check` serve it with scripts/static-serve.mjs). CI runs only `--build-only`, on the placeholder store (#380): the real Books stay here.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { firstVisitScript } from '../src/i18n/negotiate.ts';
import { mendMissing } from '../src/mend.ts';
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

/**
 * Puts `mendMissing` (#453) first in the head of a page Next exported: React writes the page's stylesheets and code
 * before any script of a component, and one of those may fail before that script runs.
 */
export function addMend(html) {
  const [start] = /<meta charset="utf-8"\s*\/?>/i.exec(html) ?? [];
  if (!start) throw new Error('A page without <meta charset>: Next writes its head another way now.');
  return html.replace(start, () => `${start}<script>(${mendMissing})()</script>`);
}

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
  for (const file of readdirSync(out, { recursive: true }).filter((f) => f.endsWith('.html')))
    writeFileSync(join(out, file), addMend(readFileSync(join(out, file), 'utf8')));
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
  if (list.status === 404) return 0; // a Release from before FILES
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

/** `cf auth whoami --json`'s answer: signed in only if it says so in JSON. */
const signedIn = (whoami) => {
  try {
    return JSON.parse(whoami).authenticated === true;
  } catch {
    return false;
  }
};

/**
 * Deploys `out` with the project's pinned `cf` (a dev dependency, docs/plan.md, Versions), or says why not: `cf` is not
 * signed in to Cloudflare until the owner's setup (#377). `run` is `execFileSync`.
 */
export function upload(run, out = OUT) {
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
  run('pnpm', ['exec', 'cf', 'deploy', out], { ...options, stdio: 'inherit' });
  return true;
}

/**
 * `pnpm release`: builds, brings the live code files, checks that folder and uploads that same folder (#503). `check`
 * throws when a Visitor would miss something, and then nothing is uploaded. False when it is built but not uploaded.
 */
export async function release({ run, check, buildOnly = false, bring = carry, out = OUT }) {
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
  if (buildOnly) return true;
  console.log(`Code files kept from the live Release: ${await bring({ out })}`);
  await check({ out, store, email });
  return upload(run, out);
}

if (import.meta.main) {
  const { execFileSync } = await import('node:child_process');
  const buildOnly = process.argv.includes('--build-only');
  // a browser and the store's code, which `--build-only` needs none of
  const check = async (build) => (await import('./finished-build.mjs')).checkBuild(build);
  if (!(await release({ run: execFileSync, check, buildOnly }))) process.exitCode = 1;
}
