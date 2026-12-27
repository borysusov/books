import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';

const SITE = resolve(import.meta.dirname, '..');

/** `name` from the environment, else from apps/site/.env.local here or in the main checkout (worktrees have none). `site`: this checkout's apps/site. */
export function envLocal(name, site = SITE) {
  if (process.env[name]) return process.env[name];
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: site, encoding: 'utf8' }).trim();
  for (const env of [join(site, '.env.local'), join(dirname(resolve(site, common)), 'apps/site/.env.local')]) {
    const value = existsSync(env) ? parseEnv(readFileSync(env, 'utf8'))[name] : undefined;
    if (value !== undefined) return value.replace(/^~(?=\/)/, process.env.HOME);
  }
  return undefined;
}

/** The real store (#273): BOOKS_STORE from the environment or apps/site/.env.local. */
export function booksStore(site = SITE) {
  const store = envLocal('BOOKS_STORE', site);
  if (store) return store;
  throw new Error('Set BOOKS_STORE to the real store (~/books-private): this run is about the real Books.');
}

/** The End card's contact address (#503): CONTACT_EMAIL, found as the store is. Never print it. */
export function contactEmail(site = SITE) {
  const email = envLocal('CONTACT_EMAIL', site);
  if (email) return email;
  throw new Error('Set CONTACT_EMAIL, the contact address on the End card, in apps/site/.env.local.');
}
