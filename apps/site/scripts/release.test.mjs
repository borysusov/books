import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { build, firstVisitPage, HEADERS, OUT, SITE, upload } from './release.mjs';
import { firstVisitScript } from '../src/i18n/negotiate.ts';

// `pnpm release` (#365): the build around Next's export, and the upload that waits for the owner's Cloudflare sign-in (#377)

describe('build', () => {
  const store = () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-store-'));
    mkdirSync(join(dir, 'public/books/example'), { recursive: true });
    writeFileSync(join(dir, 'public/books/example/abc-1024.webp'), 'webp');
    return dir;
  };

  it('runs the release build on the store, then adds / and the Web copies at their /books/… paths', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'release-out-')), 'out');
    const run = vi.fn(() => mkdirSync(out, { recursive: true }));
    build(store(), run, { env: {}, out });
    expect(run).toHaveBeenCalledOnce();
    const [cmd, args, { env }] = run.mock.calls[0];
    expect([cmd, ...args]).toEqual(['pnpm', 'exec', 'next', 'build']);
    expect(env).toMatchObject({ RELEASE: '1', SITE_URL: 'https://gotopole.by' });
    expect(readFileSync(join(out, 'index.html'), 'utf8')).toBe(firstVisitPage());
    expect(readFileSync(join(out, '_headers'), 'utf8')).toBe(HEADERS);
    expect(readFileSync(join(out, 'books/example/abc-1024.webp'), 'utf8')).toBe('webp');
  });

  it('refuses a store that is not a local folder (R2 comes with Edit mode)', () => {
    const run = vi.fn();
    expect(() => build('r2', run, { out: join(tmpdir(), 'never') })).toThrow(/local store folder/);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('firstVisitPage', () => {
  it('is a white page whose first script is the language rule', () => {
    const page = firstVisitPage();
    expect(page).toContain(`<script>${firstVisitScript()}</script>`);
    expect(page.indexOf('<script>')).toBeLessThan(page.indexOf('</head>'));
    expect(page).toMatch(/<body><\/body>/);
  });
});

describe('upload', () => {
  const signedIn = (authenticated) =>
    vi.fn((cmd, args) => (args.includes('whoami') ? JSON.stringify({ authenticated }) : ''));

  it('when cf is not signed in to Cloudflare, uploads nothing and names the owner’s setup (#377)', () => {
    const run = signedIn(false);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(upload(run)).toBe(false);
    expect(run).toHaveBeenCalledOnce();
    expect(error.mock.calls[0][0]).toMatch(/not uploaded: cf is not signed in to Cloudflare \(#377\)/);
    error.mockRestore();
  });

  it('when cf answers anything but JSON that says signed in, uploads nothing either', () => {
    const run = vi.fn(() => 'Not logged in');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(upload(run)).toBe(false);
    expect(error.mock.calls[0][0]).toMatch(/\(#377\)/);
    error.mockRestore();
  });

  it('when it is, deploys the build folder as an assets-only Worker with the project’s pinned cf', () => {
    const run = signedIn(true);
    expect(upload(run)).toBe(true);
    const [whoami, deploy] = run.mock.calls;
    expect([whoami[0], ...whoami[1]]).toEqual(['pnpm', 'exec', 'cf', 'auth', 'whoami', '--json']);
    expect([deploy[0], ...deploy[1]]).toEqual(['pnpm', 'exec', 'cf', 'deploy', OUT]);
    // from apps/site, where cf reads cloudflare.config.ts; telemetry off, as nothing about the Release leaves here
    for (const [, , options] of run.mock.calls)
      expect(options).toMatchObject({ cwd: SITE, env: { CF_SEND_TELEMETRY: 'false' } });
    const { devDependencies } = JSON.parse(readFileSync(join(SITE, 'package.json'), 'utf8'));
    expect(devDependencies.cf).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('the Release has one host', () => {
  it('no code, test or doc outside docs/retros names the host or CLI it replaced (#381)', () => {
    // spelled in pieces, so this file does not match itself
    const terms = ['wran' + 'gler', 'cloudflare ' + 'pages', 'CLOUDFLARE_' + 'PAGES'];
    const grep = spawnSync(
      'git',
      ['grep', '-i', '-l', ...terms.flatMap((t) => ['-e', t]), '--', '.', ':!docs/retros'],
      {
        cwd: join(SITE, '../..'),
        encoding: 'utf8',
      },
    );
    expect(grep.stdout).toBe('');
    expect(grep.status).toBe(1); // git grep: no match
  });
});
