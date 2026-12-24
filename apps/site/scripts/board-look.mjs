// `node scripts/board-look.mjs` (#422): the Board's look for the CSS (globals.css), made from the one the curl draws too
// (`@books/page-curl/look`): the Pages' shadow, and the raised edge as small PNGs of black and white at an opacity. Run
// it after a change there: its test fails until src/app/board.css is the new one. The PNGs (~2 KB in all) lie in the
// stylesheet, not beside it: on a slow line a file comes after the Covers' first drawing, and a new browser then froze for
// 117 ms as the first Book opened and lost the Covers' rise.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { EDGE_SLICE, PAGES_SHADOW, edgeImage, toneBytes } from '@books/page-curl/look';

export const FILE = resolve(import.meta.dirname, '../src/app/board.css');
export const SCALES = [1, 2, 3];

/** The edge's PNG rows, before compression: a filter byte (none), then grey and alpha for each px. */
export function rows(scale) {
  const { size, tones } = edgeImage(scale);
  const line = (y) =>
    Array.from(tones.subarray(y * size, (y + 1) * size)).flatMap((tone) => {
      const [black, white] = toneBytes(tone);
      return white ? [255, white] : [0, black];
    });
  return Buffer.from(Array.from({ length: size }, (_, y) => [0, ...line(y)]).flat());
}

const chunk = (type, data) => {
  const c = Buffer.alloc(12 + data.length);
  c.writeUInt32BE(data.length);
  c.write(type, 4);
  data.copy(c, 8);
  c.writeUInt32BE(crc32(c.subarray(4, 8 + data.length)), 8 + data.length);
  return c;
};

export function png(scale) {
  const { size } = edgeImage(scale);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size);
  head.writeUInt32BE(size, 4);
  head.set([8, 4], 8); // 8 bits, grey with alpha
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows(scale), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The stylesheet, with `image(scale)` as each PNG's base64. */
export function css(image = (scale) => png(scale).toString('base64')) {
  const edge = (scale, indent) =>
    `--board-edge: url('data:image/png;base64,${image(scale)}')\n${indent}  ${EDGE_SLICE * scale};`;
  return `/* Made by scripts/board-look.mjs: change the look in page-curl's look.ts, then run it. */
:root {
  /* a \`box-shadow\` is half as black at its box's edge */
  --pages-shadow: 0 0 ${PAGES_SHADOW.blur}px rgb(0 0 0 / ${2 * PAGES_SHADOW.black});
  /* a \`border-image\`, for a border this wide; its cut is in the image's own px */
  --board-edge-width: ${EDGE_SLICE}px;
  ${edge(1, '  ')}

  @media (resolution > 1x) {
    ${edge(2, '    ')}
  }

  @media (resolution > 2x) {
    ${edge(3, '    ')}
  }
}
`;
}

if (import.meta.main) writeFileSync(FILE, css());
