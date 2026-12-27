// The build `pnpm frames:check` measures (#467): the release build, the plain files Visitors get (ADR-0010), or with
// `--server` the server build, for when Edit mode brings a server back. The two are not equally smooth, so both sides
// are always made and served by the one build this returns.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { booksStore, contactEmail } from './books-store.mjs';
import { withoutSlugs } from './frames-options.mjs';

const RELEASE = {
  name: 'the release build, the plain files Visitors get',
  assertBuildable(site, base) {
    if (!existsSync(join(site, 'scripts/release.mjs')))
      throw new Error(
        `${base} has no release build to compare with: it is from before #365. Compare server builds with --server.`,
      );
  },
  // each side's own script, as each side's own Release is made; `--build-only` uploads nothing
  make: (site, run, options) =>
    run('node', ['scripts/release.mjs', '--build-only'], {
      ...options,
      cwd: site,
      env: { ...options?.env, NEXT_PUBLIC_PSEUDO_LOCALE: '' }, // as `pnpm release` does (release.mjs)
    }),
  // this checkout's server for both sides, so only the site differs; compressed, as Cloudflare sends it
  serve: (site, port) => [
    'node',
    [join(import.meta.dirname, 'static-serve.mjs'), join(site, 'out'), String(port), '--compress'],
  ],
};

const SERVER = {
  name: 'the server build',
  assertBuildable() {},
  make: (site, run, options) => run('pnpm', ['exec', 'next', 'build'], { ...options, cwd: site }),
  serve: (_site, port) => ['pnpm', ['exec', 'next', 'start', '-p', String(port)]],
};

/**
 * The build both sides are measured as: its `name`, `assertBuildable(site, base)`, which throws when `base` can't be
 * made that way, `make(site, run, options)`, where `run` is `execFileSync`, and `serve(site, port)`, the command that serves it.
 */
export const framesBuild = (server) => (server ? SERVER : RELEASE);

/** What a build of the real Books (BOOKS_STORE) for a check is made with. */
export const buildEnv = () => ({
  ...process.env,
  BOOKS_STORE: booksStore(),
  CONTACT_EMAIL: contactEmail(), // `next build` alone looks for it only in this checkout, and stops without it (#503)
  SESSION_SECRET: 'frames-check-only-secret-frames-check-only',
  OWNER_EMAILS: 'owner@example.com',
  NEXT_TELEMETRY_DISABLED: '1',
});

/** Makes `build` (`framesBuild`) of `site`. What a failed build says is printed without the real Books' slugs, which its paths carry. */
export function buildQuietly(build, site, env) {
  try {
    build.make(site, execFileSync, { env, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8', maxBuffer: 1 << 26 });
  } catch (e) {
    const books = resolve(site, env.BOOKS_STORE, 'public/books');
    if (!existsSync(books)) throw new Error('the build failed: BOOKS_STORE is not a local store with public/books');
    console.error(withoutSlugs(e.stderr || String(e), readdirSync(books)));
    throw new Error('the build failed: see above');
  }
}
