import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readlinkSync } from 'node:fs';
import { resolve } from 'node:path';

const SITE = resolve(import.meta.dirname, '..');

/**
 * The e2e server's port (#310). E2E_PORT wins; the main checkout keeps 3100 (`pnpm e2e`) and 3200 (`pnpm e2e:real`);
 * a linked worktree gets 3101–3199 (or 3201–3299 for `e2e:real`) from a hash of its checkout path, so worktrees run
 * side by side without picking ports by hand. The ranges stay clear of `frames:check`'s 3456.
 */
export function e2ePort({ checkoutPath, isMainCheckout, real = false, env = process.env }) {
  if (env.E2E_PORT) return Number(env.E2E_PORT);
  const base = real ? 3200 : 3100;
  if (isMainCheckout) return base;
  const hash = createHash('sha256').update(checkoutPath).digest().readUInt32BE(0);
  return base + 1 + (hash % 99);
}

/** This checkout's path, and whether it is the main checkout rather than a linked worktree. */
export function checkout() {
  const git = (...args) => execFileSync('git', ['rev-parse', ...args], { cwd: SITE, encoding: 'utf8' }).trim();
  const [checkoutPath, gitDir, commonDir] = [
    git('--show-toplevel'),
    git('--absolute-git-dir'),
    git('--git-common-dir'),
  ];
  return { checkoutPath, isMainCheckout: resolve(SITE, commonDir) === gitDir };
}

/** This worktree's e2e port: `pnpm e2e` and `pnpm frames`, or `pnpm e2e:real` when `real` is set. */
export const worktreePort = (real = false) => e2ePort({ ...checkout(), real });

/** The pids listening on `port`; none when nothing listens (lsof exits 1) or lsof is missing. */
export function listeners(port) {
  try {
    const out = execFileSync('lsof', ['-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
    return [...new Set(out.split('\n').filter(Boolean).map(Number))];
  } catch {
    return [];
  }
}

/** A process's working directory: /proc on Linux, lsof on a Mac; undefined when the process has gone. */
function workingDirectory(pid) {
  try {
    return readlinkSync(`/proc/${pid}/cwd`);
  } catch {
    // no /proc: a Mac
  }
  try {
    const out = execFileSync('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], { encoding: 'utf8' });
    return out
      .split('\n')
      .find((line) => line.startsWith('n'))
      ?.slice(1);
  } catch {
    return undefined;
  }
}

/** The checkout a process runs in (#323): the git top level of its working directory, else that directory. */
export function processCheckout(pid) {
  const cwd = workingDirectory(pid);
  if (!cwd) return undefined;
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    return cwd;
  }
}

/**
 * The servers listening on `port`, each with whether it belongs to this checkout (#323). Two worktrees can hash to
 * the same port; a server of another checkout is then never reused by e2e nor stopped by `pnpm e2e:stop`.
 */
export function portServers(port, checkoutPath = checkout().checkoutPath) {
  return listeners(port).flatMap((pid) => {
    const owner = processCheckout(pid);
    // no working directory: the process ended since lsof saw it
    return owner ? [{ pid, checkout: owner, ours: owner === checkoutPath }] : [];
  });
}

/** Throws when `port` is held by another checkout's server, naming that checkout and the way out (#323). */
export function assertPortIsOurs(port) {
  const other = portServers(port).find((server) => !server.ours);
  if (other) {
    throw new Error(
      `Port ${port} is held by a server of another checkout (${other.checkout}, pid ${other.pid}). ` +
        `Run with another port: E2E_PORT=<free port> pnpm e2e`,
    );
  }
}
