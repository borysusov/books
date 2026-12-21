import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { resolveStatic } from './static-serve.mjs';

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
