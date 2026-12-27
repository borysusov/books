import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { booksStore, contactEmail, envLocal } from './books-store.mjs';

// The settings a Release is built with (#503), looked for in a repository of its own: its main checkout and a worktree

let root;
const git = (...args) => execFileSync('git', args, { cwd: join(root, 'main'), stdio: 'pipe' });
/** apps/site in the main checkout or in the worktree, with `env` as its .env.local. */
const siteIn = (checkout, env) => {
  const site = join(root, checkout, 'apps/site');
  mkdirSync(site, { recursive: true });
  if (env !== undefined) writeFileSync(join(site, '.env.local'), env);
  return site;
};

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'books-store-')));
  mkdirSync(join(root, 'main'));
  git('init', '-q');
  git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '--allow-empty', '-m', 'first');
  git('worktree', 'add', '-q', '--detach', join(root, 'tree'));
  vi.stubEnv('CONTACT_EMAIL', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe('contactEmail', () => {
  it('in a worktree without .env.local, is the main checkout’s (#503)', () => {
    siteIn('main', 'OTHER=x\nCONTACT_EMAIL=main@example.com # a note\n');
    expect(contactEmail(siteIn('tree'))).toBe('main@example.com');
  });

  it('is the environment’s first, then this checkout’s own', () => {
    siteIn('main', 'CONTACT_EMAIL=main@example.com');
    const site = siteIn('tree', 'CONTACT_EMAIL=tree@example.com');
    expect(contactEmail(site)).toBe('tree@example.com');
    vi.stubEnv('CONTACT_EMAIL', 'env@example.com');
    expect(contactEmail(site)).toBe('env@example.com');
  });

  it.each([
    ['in no file', undefined],
    ['empty', 'CONTACT_EMAIL='],
  ])('is an error that names the setting when it is %s', (_, env) => {
    siteIn('main', env);
    expect(() => contactEmail(siteIn('tree'))).toThrow(/CONTACT_EMAIL/);
  });
});

describe('booksStore', () => {
  it('is an error that names the setting when it is missing, never the placeholder Books', () => {
    vi.stubEnv('BOOKS_STORE', '');
    expect(envLocal('BOOKS_STORE', siteIn('tree'))).toBeUndefined();
    expect(() => booksStore(siteIn('tree'))).toThrow(/BOOKS_STORE/);
  });
});
