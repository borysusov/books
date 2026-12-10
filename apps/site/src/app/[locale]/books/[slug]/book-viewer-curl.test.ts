// The Book viewer hands PageCurl Pages shown and takes Pages shown back: no Sheets ↔ Pages conversion of its own, and
// no remount of the curl by key to move it, as PageCurl jumps in place when its "open at" changes (#327).
// Read from the source, as the Shelf's import rule is (src/widgets/shelf-imports.test.ts): the viewer needs a browser.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'BookViewer.tsx'), 'utf8');
// the <PageCurl … /> element: its props, up to the line that closes it
const curl = /<PageCurl\b([\s\S]*?)\n\s*\/>/.exec(source)?.[1];

test('the Book viewer renders the curl', () => {
  expect(curl).toBeDefined();
});

test('the Book viewer converts no Sheets to Pages: it imports no conversion from page-curl', () => {
  const imports = [...source.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'@books\/page-curl[^']*'/g)].map(
    (m) => m[1]!,
  );
  expect(imports.join(',')).not.toMatch(/\bpagesShown\b/);
});

test('the Book viewer passes the curl no Sheets turned', () => {
  expect(curl).not.toMatch(/\bindex=/);
  expect(curl).not.toMatch(/\{\s*turned\s*\}/);
});

test('the Book viewer does not remount the curl by key', () => {
  expect(curl).not.toMatch(/\bkey=/);
  expect(source).not.toMatch(/\bcurlKey\b/);
});
