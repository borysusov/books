import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { build, firstVisitPage, HEADERS, OUT, upload } from './release.mjs';
import { firstVisitScript } from '../src/i18n/negotiate.ts';

// `pnpm release` (#365): the build around Next's export, and the upload that waits for the Cloudflare project (#377)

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
  it('without a Cloudflare Pages project, uploads nothing and says the project is not set up', () => {
    const run = vi.fn();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(upload(undefined, run)).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(error.mock.calls[0][0]).toMatch(/not uploaded: no Cloudflare Pages project is set up \(#377\)/);
    error.mockRestore();
  });

  it('with one, deploys the build folder with a pinned wrangler', () => {
    const run = vi.fn();
    expect(upload('books-site', run)).toBe(true);
    const [cmd, args] = run.mock.calls[0];
    expect([cmd, ...args]).toEqual(
      expect.arrayContaining(['pnpm', 'dlx', 'pages', 'deploy', OUT, '--project-name', 'books-site']),
    );
    expect(args[1]).toMatch(/^wrangler@\d+\.\d+\.\d+$/);
  });
});

it('never leaves its test output in the real build folder', () => {
  expect(existsSync(join(OUT, 'books/example'))).toBe(false);
});
