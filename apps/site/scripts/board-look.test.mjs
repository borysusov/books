import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { FILE, SCALES, css, rows } from './board-look.mjs';

it('board.css is the look the curl draws (else run node scripts/board-look.mjs) (#422)', () => {
  const images = [];
  const rest = readFileSync(FILE, 'utf8').replace(/(?<=base64,)[^']+/g, (image) => {
    images.push(image);
    return '';
  });
  expect(rest).toBe(css(() => ''));
  // each image's pixels, not its bytes: another version of zlib packs them another way
  for (const [i, scale] of SCALES.entries()) {
    const png = Buffer.from(images[i], 'base64');
    const at = png.indexOf('IDAT');
    const data = png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4));
    expect(inflateSync(data).equals(rows(scale)), `the edge at ${scale}x`).toBe(true);
  }
});
