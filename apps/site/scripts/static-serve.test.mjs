import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { HEADERS } from './release.mjs';
import { headersFor, parseHeaders, resolveStatic } from './static-serve.mjs';

// The e2e stand-in for Cloudflare Pages (#365): which file a path gets, and with which status
const root = mkdtempSync(join(tmpdir(), 'static-serve-'));
for (const file of [
  'index.html',
  '404.html',
  'en.html',
  'en/404.html',
  'en/books/x.html',
  'en/books/x.txt',
  'books/x/a.webp',
]) {
  mkdirSync(join(root, file, '..'), { recursive: true });
  writeFileSync(join(root, file), file);
}

it.each([
  ['/', 'index.html', 200],
  ['/en', 'en.html', 200],
  ['/en/books/x', 'en/books/x.html', 200],
  ['/en/books/x.txt', 'en/books/x.txt', 200],
  ['/books/x/a.webp', 'books/x/a.webp', 200],
  ['/en/missing', 'en/404.html', 404], // the nearest 404.html up the path
  ['/en/books/missing', 'en/404.html', 404],
  ['/missing.txt', '404.html', 404],
  ['/../../etc/passwd', '404.html', 404], // never outside the folder
])('%s → %s (%i)', (path, file, status) => {
  expect(resolveStatic(root, path)).toEqual({ file: join(root, file), status });
});

it('never serves Pages’ own _headers file', () => {
  writeFileSync(join(root, '_headers'), '/books/*\n  X: y\n');
  expect(resolveStatic(root, '/_headers')).toEqual({ file: join(root, '404.html'), status: 404 });
});

it('applies the _headers rules the release writes, over Pages’ own revalidate-every-time default', () => {
  const rules = parseHeaders(HEADERS);
  const immutable = 'public, max-age=31536000, immutable';
  expect(headersFor(rules, '/books/x/abc-1024.webp')['cache-control']).toBe(immutable);
  expect(headersFor(rules, '/_next/static/chunks/a.js')['cache-control']).toBe(immutable);
  expect(headersFor(rules, '/en/books/x')['cache-control']).toBe('public, max-age=0, must-revalidate');
  expect(headersFor(rules, '/booksx/a.webp')['cache-control']).toBe('public, max-age=0, must-revalidate');
});
