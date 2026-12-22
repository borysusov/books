import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { HEADERS } from './release.mjs';
import { encodingFor, headersFor, parseHeaders, resolveStatic, responseFor } from './static-serve.mjs';

// The e2e stand-in for Workers static assets (#381), with cloudflare.config.ts's `auto-trailing-slash` and `404-page`:
// which file a path gets, with which status, or where it redirects. Every row is what Cloudflare's own asset Worker
// answered for the same folder, run locally in Miniflare 5.20261216.0 (the one cf 1.2.0 installs) on 2026-12-21.
const root = mkdtempSync(join(tmpdir(), 'static-serve-'));
for (const file of [
  'index.html',
  '404.html',
  'en.html',
  'en/404.html',
  'pl.html',
  'pl/404.html',
  'en/books/x.html',
  'en/books/x.txt',
  'books/x/a.webp',
  '_next/static/chunks/a.js',
  'folder/index.html',
  'en/__next.$d$locale.txt', // a Next segment file
]) {
  mkdirSync(join(root, file, '..'), { recursive: true });
  writeFileSync(join(root, file), file);
}
writeFileSync(join(root, '_headers'), HEADERS);

it.each([
  ['/', 'index.html', 200],
  ['/en', 'en.html', 200],
  ['/en/books/x', 'en/books/x.html', 200], // a Book screen
  ['/en/books/x.txt', 'en/books/x.txt', 200],
  ['/books/x/a.webp', 'books/x/a.webp', 200],
  ['/_next/static/chunks/a.js', '_next/static/chunks/a.js', 200],
  ['/folder/', 'folder/index.html', 200],
  ['/en/__next.%24d%24locale.txt', 'en/__next.$d$locale.txt', 200],
  ['/en/missing', 'en/404.html', 404], // the nearest 404.html up the path
  ['/en/books/missing', 'en/404.html', 404],
  ['/pl/missing', 'pl/404.html', 404], // the Polish not-found screen
  ['/missing.txt', '404.html', 404],
  ['/books/x/missing.webp', '404.html', 404],
  ['/etc/passwd', '404.html', 404],
  ['/_headers', '404.html', 404], // Workers' own config is never served
])('%s → %s (%i)', (path, file, status) => {
  expect(resolveStatic(root, path)).toEqual({ file: join(root, file), status });
});

it.each([
  ['/index.html', '/'],
  ['/index', '/'],
  ['/en/', '/en'],
  ['/en.html', '/en'],
  ['/en/index.html', '/en'],
  ['/en/books/x.html', '/en/books/x'],
  ['/en/books/x/', '/en/books/x'],
  ['/404.html', '/404'],
  ['/folder', '/folder/'],
  ['/folder.html', '/folder/'],
  ['/folder/index.html', '/folder/'],
  ['/folder/index', '/folder/'],
  // a path whose encodeURIComponent spelling differs goes there first, as the browser sends `$` as it is
  ['/en/__next.$d$locale.txt', '/en/__next.%24d%24locale.txt'],
  ['/en/missing$', '/en/missing%24'],
  ['/../../etc/passwd', '/etc/passwd'], // never outside the folder
])('%s redirects to %s (307)', (path, location) => {
  expect(resolveStatic(root, path)).toEqual({ location, status: 307 });
});

it('applies the _headers rules the release writes, over Workers’ own revalidate-every-time default', () => {
  const rules = parseHeaders(HEADERS);
  const immutable = 'public, max-age=31536000, immutable';
  const revalidate = 'public, max-age=0, must-revalidate';
  expect(headersFor(rules, '/books/x/abc-1024.webp')['cache-control']).toBe(immutable);
  expect(headersFor(rules, '/_next/static/chunks/a.js')['cache-control']).toBe(immutable);
  expect(headersFor(rules, '/')['cache-control']).toBe(revalidate);
  expect(headersFor(rules, '/en')['cache-control']).toBe(revalidate);
  expect(headersFor(rules, '/en/books/x')['cache-control']).toBe(revalidate);
  expect(headersFor(rules, '/pl/missing')['cache-control']).toBe(revalidate);
  expect(headersFor(rules, '/booksx/a.webp')['cache-control']).toBe(revalidate);
});

it.each([
  ['/', 200, 'text/html; charset=utf-8', 'public, max-age=0, must-revalidate'],
  ['/en', 200, 'text/html; charset=utf-8', 'public, max-age=0, must-revalidate'],
  ['/en/books/x', 200, 'text/html; charset=utf-8', 'public, max-age=0, must-revalidate'],
  ['/pl/missing', 404, 'text/html; charset=utf-8', 'public, max-age=0, must-revalidate'],
  ['/_next/static/chunks/a.js', 200, 'text/javascript; charset=utf-8', 'public, max-age=31536000, immutable'],
  ['/books/x/a.webp', 200, 'image/webp', 'public, max-age=31536000, immutable'],
])('%s: status %i, %s, %s, as Workers answered', (path, status, type, cache) => {
  expect(responseFor(root, parseHeaders(HEADERS), path)).toMatchObject({
    status,
    headers: { 'content-type': type, 'cache-control': cache },
  });
});

it('sends the _headers rules on a 404 too, and keeps the query string on a redirect, as Workers does', () => {
  const rules = parseHeaders(HEADERS);
  expect(responseFor(root, rules, '/books/x/missing.webp')).toMatchObject({
    status: 404,
    file: join(root, '404.html'),
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' },
  });
  expect(responseFor(root, rules, '/pl/missing').headers['cache-control']).toBe('public, max-age=0, must-revalidate');
  expect(responseFor(root, rules, '/en/', '?q=1')).toEqual({ status: 307, headers: { location: '/en?q=1' } });
});

it('sends text compressed as Cloudflare does, brotli first, and images as they are (#384)', () => {
  expect(encodingFor('text/javascript; charset=utf-8', 'gzip, deflate, br, zstd')).toBe('br');
  expect(encodingFor('text/html; charset=utf-8', 'gzip, deflate')).toBe('gzip');
  expect(encodingFor('text/css; charset=utf-8', '')).toBeUndefined();
  expect(encodingFor('image/svg+xml', 'br')).toBe('br');
  expect(encodingFor('image/webp', 'gzip, br')).toBeUndefined();
  expect(encodingFor('font/woff2', 'gzip, br')).toBeUndefined();
});
