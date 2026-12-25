import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { addMend, build, carry, firstVisitPage, HEADERS, OUT, SITE, upload } from './release.mjs';
import { firstVisitScript } from '../src/i18n/negotiate.ts';

// `pnpm release` (#365): the build around Next's export, and the upload that waits for the owner's Cloudflare sign-in (#377)

const storeOf = () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-store-'));
  mkdirSync(join(dir, 'public/books/example'), { recursive: true });
  writeFileSync(join(dir, 'public/books/example/abc-1024.webp'), 'webp');
  return dir;
};

describe('build', () => {
  it('runs the release build on the store, then adds / and the Web copies at their /books/… paths', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'release-out-')), 'out');
    const run = vi.fn(() => mkdirSync(out, { recursive: true }));
    build(storeOf(), run, { env: {}, out });
    expect(run).toHaveBeenCalledOnce();
    const [cmd, args, { env }] = run.mock.calls[0];
    expect([cmd, ...args]).toEqual(['pnpm', 'exec', 'next', 'build']);
    expect(env).toMatchObject({ RELEASE: '1', SITE_URL: 'https://gotopole.by' });
    expect(readFileSync(join(out, 'index.html'), 'utf8')).toBe(firstVisitPage());
    expect(readFileSync(join(out, '_headers'), 'utf8')).toBe(HEADERS);
    expect(readFileSync(join(out, 'books/example/abc-1024.webp'), 'utf8')).toBe('webp');
  });

  it('puts the script that mends missing files (#453) before the styles and code of every page', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'release-out-')), 'out');
    const page =
      '<!DOCTYPE html><html><head><meta charSet="utf-8"/><link rel="stylesheet" href="/a.css"/></head></html>';
    build(
      storeOf(),
      () => {
        mkdirSync(join(out, 'en/books'), { recursive: true });
        for (const f of ['en.html', '404.html', 'en/books/example.html']) writeFileSync(join(out, f), page);
      },
      { env: {}, out },
    );
    for (const f of ['en.html', '404.html', 'en/books/example.html']) {
      const html = readFileSync(join(out, f), 'utf8');
      const script = /<script>(.*?)<\/script>/s.exec(html);
      expect(html.indexOf('/a.css')).toBeGreaterThan(script.index);
      expect(() => new Function(script[1])).not.toThrow(); // sent as its source, its types taken off
    }
    expect(() => addMend('<html><head></head></html>')).toThrow(/charset/);
  });

  it('refuses a store that is not a local folder (R2 comes with Edit mode)', () => {
    const run = vi.fn();
    expect(() => build('r2', run, { out: join(tmpdir(), 'never') })).toThrow(/local store folder/);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('carry: a page opened before a Release still finds its code (#453)', () => {
  const made = (files) => {
    const out = mkdtempSync(join(tmpdir(), 'release-out-'));
    build(
      storeOf(),
      () => {
        mkdirSync(out, { recursive: true });
        for (const [f, text] of Object.entries(files)) {
          mkdirSync(join(out, f, '..'), { recursive: true });
          writeFileSync(join(out, f), text);
        }
      },
      { env: {}, out },
    );
    return out;
  };
  /** A live site: the folder `out`, and whatever else it lists. */
  const live = (out, list) => (url) => {
    const f = url.replace('https://live/', '');
    if (f === 'release.json' && list) return Promise.resolve(new Response(JSON.stringify(list)));
    const file = join(out, f);
    return Promise.resolve(existsSync(file) ? new Response(readFileSync(file)) : new Response('', { status: 404 }));
  };

  it('brings the live Release’s own code files, and drops those that one had carried', async () => {
    const [a, b, c] = ['a', 'b', 'c'].map((n) =>
      made({ [`_next/static/chunks/${n}.js`]: n, '_next/static/chunks/same.js': `same in ${n}` }),
    );
    expect(await carry({ out: b, from: 'https://live', get: live(a) })).toBe(1);
    expect(readFileSync(join(b, '_next/static/chunks/a.js'), 'utf8')).toBe('a');
    expect(readFileSync(join(b, '_next/static/chunks/same.js'), 'utf8')).toBe('same in b');
    expect(await carry({ out: c, from: 'https://live', get: live(b) })).toBe(1);
    expect(existsSync(join(c, '_next/static/chunks/b.js'))).toBe(true);
    expect(existsSync(join(c, '_next/static/chunks/a.js'))).toBe(false);
  });

  it('writes nothing outside the code folder, and stops the Release when a listed file does not come', async () => {
    const out = made({ '_next/static/x.js': 'x' });
    const bad = ['index.html', '_next/static/../../evil.js'];
    expect(await carry({ out, from: 'https://live', get: live(out, bad) })).toBe(0);
    await expect(carry({ out, from: 'https://live', get: live(out, ['_next/static/gone.js']) })).rejects.toThrow(/404/);
  });

  it('carries nothing from a Release that has no list yet', async () => {
    const out = made({});
    expect(await carry({ out, from: 'https://live', get: async () => new Response('', { status: 404 }) })).toBe(0);
  });
});

describe('firstVisitPage', () => {
  it('is an empty page in the site’s background whose first script is the language rule', () => {
    const page = firstVisitPage();
    const theme = readFileSync(join(SITE, '../../packages/ui/src/styles/globals.css'), 'utf8');
    expect(page).toContain(`<style>html{background:${/--background: (#\w{6});/.exec(theme)[1]}}</style>`);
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
