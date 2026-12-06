import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
