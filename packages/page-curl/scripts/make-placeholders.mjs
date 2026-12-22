#!/usr/bin/env node
// Usage: page-curl-placeholders <out-dir> [<width> <height>]
// Writes placeholder pages (SVG) into <out-dir>, drawn at <width> × <height> (default 1536 × 2048, a 3:4 portrait
// picture-book page): see placeholder-page.mjs. Real scans dropped into the same folder are used instead.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { placeholderPage } from './placeholder-page.mjs';

const [dir, w, h] = process.argv.slice(2);
const out = resolve(dir ?? 'public/pages');
const width = Number(w ?? 1536);
const height = Number(h ?? 2048);
if (!(width > 0 && height > 0)) throw new Error('usage: page-curl-placeholders <out-dir> [<width> <height>]');
const PAGES = 6; // 3 Spreads, enough for the curl lab; the placeholder Books take their length from `shapes.json` (#364)

mkdirSync(out, { recursive: true });
for (let n = 0; n <= PAGES; n++) {
  writeFileSync(join(out, `placeholder-${String(n).padStart(2, '0')}.svg`), placeholderPage(n, { width, height }));
}
console.log(`wrote ${PAGES + 1} placeholder pages (${width} × ${height}) to ${out}`);
