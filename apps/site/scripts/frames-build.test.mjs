import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { framesBuild } from './frames-build.mjs';

// `pnpm frames:check` (#467): `framesBuild(server)` is the one build both sides are made and served as: the release
// build, the plain files Visitors get, or with `--server` the server build.

let site;
beforeEach(() => (site = mkdtempSync(join(tmpdir(), 'frames-build-'))));
afterEach(() => rmSync(site, { recursive: true, force: true }));

/** The commands that build and serve `site`, as one text each. */
function commands(build) {
  const run = vi.fn();
  build.make(site, run);
  const [[command, args, options]] = run.mock.calls;
  const [server, serverArgs] = build.serve(site, 3456);
  return { made: [command, ...args].join(' '), options, served: [server, ...serverArgs].join(' ') };
}

describe('framesBuild', () => {
  it('makes the release build and serves its plain files, and uploads nothing (#467)', () => {
    const { made, options, served } = commands(framesBuild(false));
    expect(made).toBe('node scripts/release.mjs --build-only');
    expect(options.cwd).toBe(site);
    expect(served).toMatch(/^node \S+\/scripts\/static-serve\.mjs /);
    // compressed, as Cloudflare sends it: the first visit's throttled line downloads what a Visitor's does
    expect(served.endsWith(` ${join(site, 'out')} 3456 --compress`)).toBe(true);
  });

  it('never builds the pseudo-language into it, even if .env.local turns it on (#467)', () => {
    const run = vi.fn();
    framesBuild(false).make(site, run, { env: { NEXT_PUBLIC_PSEUDO_LOCALE: '1', BOOKS_STORE: '/store' } });
    expect(run.mock.calls[0][2].env).toEqual({ NEXT_PUBLIC_PSEUDO_LOCALE: '', BOOKS_STORE: '/store' });
  });

  it('makes and serves the server build with --server (#467)', () => {
    const { made, options, served } = commands(framesBuild(true));
    expect(made).toBe('pnpm exec next build');
    expect(options.cwd).toBe(site);
    expect(served).toBe('pnpm exec next start -p 3456');
  });

  it('stops at a base from before the release build, and says what to do (#467)', () => {
    expect(() => framesBuild(false).assertBuildable(site, 'abc1234')).toThrow(/abc1234 .*no release build.*--server/);
    expect(() => framesBuild(true).assertBuildable(site, 'abc1234')).not.toThrow();
    mkdirSync(join(site, 'scripts'));
    writeFileSync(join(site, 'scripts/release.mjs'), '');
    expect(() => framesBuild(false).assertBuildable(site, 'abc1234')).not.toThrow();
  });
});
