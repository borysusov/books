import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { build, carry, firstVisitPage, HEADERS, OUT, release, SITE, upload, withLivePages } from './release.mjs';
import { firstVisitScript } from '../src/i18n/negotiate.ts';

// `pnpm release` (#365): the build around Next's export, the live code files it brings along, and the upload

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
});

it('withLivePages: the new Release’s files with the pages that are live now, a page only the new one has as it is', async () => {
  const out = mkdtempSync(join(tmpdir(), 'release-out-'));
  mkdirSync(join(out, '_next/static'), { recursive: true });
  const files = { 'en.html': 'new', 'fresh.html': 'fresh', _headers: 'new', '_next/static/a.js': 'new' };
  for (const [f, text] of Object.entries(files)) writeFileSync(join(out, f), text);
  const get = async (url) => (url.endsWith('/fresh.html') ? new Response('', { status: 404 }) : new Response('live'));
  const first = await withLivePages({ out, from: 'https://live', get });
  const now = (dir) => Object.keys(files).map((f) => readFileSync(join(dir, f), 'utf8'));
  expect(now(first)).toEqual(['live', 'fresh', 'new', 'new']);
  expect(now(out)).toEqual(Object.values(files)); // the checked build itself is untouched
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

describe('release: what goes live is the build that was checked (#503)', () => {
  let out, happened, run, bring, check, filesFirst, everywhere;
  beforeEach(() => {
    out = join(mkdtempSync(join(tmpdir(), 'release-out-')), 'out');
    happened = [];
    vi.stubEnv('BOOKS_STORE', storeOf());
    vi.stubEnv('CONTACT_EMAIL', 'made-up@books.test');
    vi.stubEnv('NEXT_PUBLIC_PSEUDO_LOCALE', '1');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    /** Every file of the build and what is in it. */
    const files = () =>
      readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => [f.name, readFileSync(join(f.parentPath, f.name), 'utf8')]);
    run = vi.fn((_, args, options) => {
      if (args.includes('build')) {
        mkdirSync(out, { recursive: true });
        writeFileSync(join(out, 'address.txt'), options.env.CONTACT_EMAIL);
        happened.push('build');
      }
      if (args.includes('deploy')) happened.push(['upload', args.at(-1), files()]);
    });
    bring = async ({ out }) => {
      writeFileSync(join(out, 'carried.js'), 'live');
      return 1;
    };
    check = vi.fn(async ({ out }) => void happened.push(['check', out, files()]));
    filesFirst = async () => 'files first';
    everywhere = async () => void happened.push('a minute');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('checks the folder last of all, the live code files in it, then uploads its files, and a minute later that folder as it is', async () => {
    await release({ run, check, bring, filesFirst, everywhere, out });
    const [built, [, checked, seen], [, first], waited, [, uploaded, sent], ...more] = happened;
    expect([built, more]).toEqual(['build', []]); // one build, none after the check
    expect([first, waited]).toEqual(['files first', 'a minute']);
    expect([checked, uploaded]).toEqual([out, out]);
    expect(sent).toEqual(seen);
    expect(seen).toContainEqual(['carried.js', 'live']);
  });

  it('uploads nothing when the check fails', async () => {
    check.mockRejectedValue(new Error('no contact address'));
    await expect(release({ run, check, bring, filesFirst, everywhere, out })).rejects.toThrow('no contact address');
    expect(run.mock.calls.filter(([, args]) => args.includes('cf'))).toEqual([]);
  });

  it('builds with the address it then looks for, without the pseudo-language and with pictures of its own', async () => {
    await release({ run, check, bring, filesFirst, everywhere, out });
    expect(readFileSync(join(out, 'address.txt'), 'utf8')).toBe('made-up@books.test');
    expect(check.mock.calls[0][0]).toMatchObject({ email: 'made-up@books.test' });
    expect(run.mock.calls[0][2].env).toMatchObject({ NEXT_PUBLIC_PSEUDO_LOCALE: '', PUBLIC_FILES_URL: '' });
  });

  it('refuses the made-up address of .env.example before it builds', async () => {
    vi.stubEnv('CONTACT_EMAIL', 'contact@example.com');
    await expect(release({ run, check, bring, filesFirst, everywhere, out })).rejects.toThrow(
      /CONTACT_EMAIL is a made-up address/,
    );
    expect(run).not.toHaveBeenCalled();
  });

  it('with --build-only neither checks nor uploads, and keeps the pseudo-language', async () => {
    await release({ run, check, bring, filesFirst, everywhere, out, buildOnly: true });
    expect(happened).toEqual(['build']);
    expect(run.mock.calls[0][2].env.NEXT_PUBLIC_PSEUDO_LOCALE).toBe('1');
  });
});

it('upload deploys the build folder as an assets-only Worker with the project’s pinned cf', () => {
  const run = vi.fn();
  upload(run);
  // from apps/site, where cf reads cloudflare.config.ts; telemetry off, as nothing about the Release leaves here
  expect(run).toHaveBeenCalledExactlyOnceWith(
    'pnpm',
    ['exec', 'cf', 'deploy', OUT],
    expect.objectContaining({ cwd: SITE, env: expect.objectContaining({ CF_SEND_TELEMETRY: 'false' }) }),
  );
  const { devDependencies } = JSON.parse(readFileSync(join(SITE, 'package.json'), 'utf8'));
  expect(devDependencies.cf).toMatch(/^\d+\.\d+\.\d+$/);
});
