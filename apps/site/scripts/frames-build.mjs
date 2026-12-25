// The build `pnpm frames:check` measures (#467): the release build, the plain files Visitors get (ADR-0010), or with
// `--server` the server build, for when Edit mode brings a server back. The two are not equally smooth, so both sides
// are always made and served by the one build this returns.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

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
