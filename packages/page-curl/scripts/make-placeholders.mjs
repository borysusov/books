#!/usr/bin/env node
// Usage: page-curl-placeholders <out-dir>
// Writes placeholder pages (SVG) into <out-dir>: a grid, a large page number, small text and
// hairlines, so sharpness and distortion are easy to judge. SVG is rasterised in the browser at the
// exact device-pixel size of the page. Real scans dropped into the same folder are used instead.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'public/pages');
mkdirSync(out, { recursive: true });

const W = 1536; // a 3:4 portrait picture-book page
const H = 2048;
const PAGES = 6; // a Preview of 3 Spreads, as every real Book has (#272)

const ru = 'Жили-были дед да баба. Была у них курочка Ряба.';
const en = 'The quick brown fox jumps over the lazy dog. 0123456789';

function grid(color, major) {
  let s = '';
  const step = W / 20;
  for (let i = 0; i <= 20; i++) {
    const x = (i * step).toFixed(2);
    s += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="${i % 5 ? color : major}" stroke-width="${i % 5 ? 2 : 3}"/>`;
  }
  for (let y = 0, i = 0; y <= H + 0.1; y += step, i++) {
    s += `<line x1="0" y1="${y.toFixed(2)}" x2="${W}" y2="${y.toFixed(2)}" stroke="${i % 5 ? color : major}" stroke-width="${i % 5 ? 2 : 3}"/>`;
  }
  return s;
}

function text(x, y, size, lines, fill) {
  return lines
    .map(
      (l, i) =>
        `<text x="${x}" y="${y + i * size * 1.35}" font-size="${size}" fill="${fill}" font-family="Georgia, 'Times New Roman', serif">${l}</text>`,
    )
    .join('');
}

function hairlines(x, y, fill) {
  let s = '';
  for (let i = 0; i < 40; i++) s += `<rect x="${x + i * 6}" y="${y}" width="3" height="120" fill="${fill}"/>`;
  for (let i = 0; i < 40; i++)
    s += `<rect x="${x + 260}" y="${y + i * 3}" width="240" height="1" fill="${fill}" opacity="${i % 2 ? 0 : 1}"/>`;
  return s;
}

function page(n) {
  const cover = n === 0;
  const bg = cover ? '#1f5f8b' : '#fffdf8';
  const ink = cover ? '#ffffff' : '#1a1a1a';
  const label = cover ? 'COVER' : String(n);
  const body = [];
  for (let i = 0; i < 6; i++) body.push(i % 2 ? en : ru);
  // The outline sits a few px in from the edge: the seed clears a dark line right at a Page's edge (#296).
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${bg}"/>
${grid(cover ? '#3f7fab' : '#d9e2ea', cover ? '#6fa3c7' : '#9fb3c4')}
<circle cx="${W / 2}" cy="${H * 0.42}" r="${W * 0.36}" fill="none" stroke="${cover ? '#ffd166' : '#d1495b'}" stroke-width="6"/>
<line x1="0" y1="0" x2="${W}" y2="${H}" stroke="${cover ? '#ffd166' : '#00798c'}" stroke-width="3"/>
<line x1="${W}" y1="0" x2="0" y2="${H}" stroke="${cover ? '#ffd166' : '#00798c'}" stroke-width="3"/>
<text x="${W / 2}" y="${H * 0.42 + (cover ? 90 : 300)}" font-size="${cover ? 260 : 860}" text-anchor="middle" fill="${ink}" font-family="Helvetica, Arial, sans-serif" font-weight="700">${label}</text>
${cover ? text(W / 2 - 330, H * 0.57, 110, ['Placeholder', 'Book'], ink) : ''}
${text(70, H * 0.7, 33, body.slice(0, 3), ink)}
${text(70, H * 0.79, 27, body.slice(3), ink)}
${text(70, H * 0.88, 21, [en, ru], ink)}
${hairlines(70, H * 0.92, ink)}
<text x="40" y="80" font-size="48" fill="${ink}" font-family="Helvetica, Arial, sans-serif">${label} · TL</text>
<text x="${W - 40}" y="80" font-size="48" text-anchor="end" fill="${ink}" font-family="Helvetica, Arial, sans-serif">TR · ${label}</text>
<text x="40" y="${H - 40}" font-size="48" fill="${ink}" font-family="Helvetica, Arial, sans-serif">${label} · BL</text>
<text x="${W - 40}" y="${H - 40}" font-size="48" text-anchor="end" fill="${ink}" font-family="Helvetica, Arial, sans-serif">BR · ${label}</text>
<rect x="7.5" y="7.5" width="${W - 15}" height="${H - 15}" fill="none" stroke="${ink}" stroke-width="3"/>
</svg>
`;
}

for (let n = 0; n <= PAGES; n++) {
  writeFileSync(join(out, `placeholder-${String(n).padStart(2, '0')}.svg`), page(n));
}
console.log(`wrote ${PAGES + 1} placeholder pages to ${out}`);
