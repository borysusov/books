import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const SITE = resolve(import.meta.dirname, '..');

/** `name` from the environment, else from apps/site/.env.local here or in the main checkout (worktrees have none). */
export function envLocal(name) {
  if (process.env[name]) return process.env[name];
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: SITE, encoding: 'utf8' }).trim();
  for (const env of [join(SITE, '.env.local'), join(dirname(resolve(SITE, common)), 'apps/site/.env.local')]) {
    const line = existsSync(env) && readFileSync(env, 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'));
    if (line)
      return line[1]
        .trim()
        .replace(/^['"]|['"]$/g, '')
        .replace(/^~(?=\/)/, process.env.HOME);
  }
  return undefined;
}

/** The real store (#273): BOOKS_STORE from the environment or apps/site/.env.local. */
export function booksStore() {
  const store = envLocal('BOOKS_STORE');
  if (store) return store;
  throw new Error('Set BOOKS_STORE to the real store (~/books-private): this run is about the real Books.');
}
