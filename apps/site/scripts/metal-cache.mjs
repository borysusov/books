// The test browser's compiled GPU programs, for a first visit in a truly new browser (#384). macOS keeps them per app,
// outside the browser's profile, in `$(getconf DARWIN_USER_CACHE_DIR)<bundle id>/`: a fresh browser with a fresh profile
// still starts with the last run's, and shows none of what a Visitor's first visit does.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** The one app whose cache this empties: Playwright's own browser. Never the browsers the owner uses. */
const TEST_BROWSER = 'com.google.chrome.for.testing.helper';
const PARTS = ['com.apple.metal', 'com.apple.metalfe', 'com.apple.gpuarchiver'];

const sh = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim();

/** The pids among `ps` lines (`pid command`) that belong to the app that `exe` is in. */
export function pidsOf(exe, ps) {
  const app = exe.slice(0, exe.lastIndexOf('.app/') + 5);
  return ps
    .split('\n')
    .map((l) => l.trim().match(/^(\d+) (.*)$/))
    .filter((m) => m?.[2].startsWith(app))
    .map((m) => Number(m[1]));
}

/** The test browser's cache folder under `caches`; throws for a browser that is not Playwright's, or an odd folder. */
export function cacheFolder(exe, caches) {
  if (!exe.includes('/Google Chrome for Testing.app/')) throw new Error(`not Playwright's own browser: ${exe}`);
  if (!/^\/(private\/)?var\/folders\/.+\/C\/$/.test(caches)) throw new Error(`unexpected cache folder: ${caches}`);
  return join(caches, TEST_BROWSER);
}

/**
 * Empties the Metal cache of the browser at `exe` (Playwright's `executablePath()`), so its next start is a new
 * browser's. Throws while one of it runs, another session's too: it would write its programs back.
 */
export function clearMetalCache(exe) {
  if (process.platform !== 'darwin') return;
  const folder = cacheFolder(exe, `${sh('getconf', 'DARWIN_USER_CACHE_DIR')}`);
  const pids = pidsOf(exe, sh('ps', '-axww', '-o', 'pid=,command='));
  if (pids.length) throw new Error(`a test browser still runs (pid ${pids.join(', ')}): close it, then run this again`);
  for (const part of PARTS) rmSync(join(folder, part), { recursive: true, force: true });
  const left = existsSync(folder) ? readdirSync(folder, { recursive: true, withFileTypes: true }) : [];
  if (left.some((f) => f.isFile())) throw new Error(`the Metal cache is not empty: ${folder}`);
}
