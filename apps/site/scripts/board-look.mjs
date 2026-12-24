// `node scripts/board-look.mjs` (#422, #423): the Board's look for the CSS (globals.css), made from the one the curl draws
// too (`@books/page-curl/look`): the Pages' shadow, the Joint, and the raised edge and the spine band's linen as small PNGs
// of black and white at an opacity. Run it after a change there: its test fails until src/app/board.css is the new one. The
// PNGs (~20 KB in all) lie in the stylesheet, not beside it: on a slow line a file comes after the Covers' first drawing,
// and a new browser then froze for 117 ms as the first Book opened and lost the Covers' rise.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import {
  EDGE_SLICE,
  JOINT,
  LINEN,
  PAGES_SHADOW,
  edgeImage,
  jointStops,
  linenTile,
  toneBytes,
} from '@books/page-curl/look';

export const FILE = resolve(import.meta.dirname, '../src/app/board.css');
export const SCALES = [1, 2, 3];

/** The edge's PNG, before compression: 8 bits of grey and of alpha a px. */
function edge(scale) {
  const { size, tones } = edgeImage(scale);
  const px = Array.from(tones, (tone) => {
    const [black, white] = toneBytes(tone);
    return white ? [255, white] : [0, black];
  });
  return { size, format: [8, 4], extra: [], rows: rows(size, px.flat()) };
}

/** The linen's: 4 bits a px, a place in the list of its tones. */
function linen(scale) {
  const { size, tones } = linenTile(scale);
  const list = [...new Set(tones)].sort((a, b) => a - b);
  if (list.length > 16) throw new Error(`The linen has ${list.length} tones, a 4-bit PNG holds 16: LINEN.steps`);
  const at = Array.from(tones, (tone) => list.indexOf(tone));
  const bytes = Array.from({ length: at.length / 2 }, (_, i) => (at[2 * i] << 4) | at[2 * i + 1]);
  const colours = list.flatMap((tone) => Array(3).fill(tone > 0 ? 255 : 0));
  const opacities = list.map((tone) => Math.max(...toneBytes(tone)));
  const extra = [chunk('PLTE', Buffer.from(colours)), chunk('tRNS', Buffer.from(opacities))];
  return { size, format: [4, 3], extra, rows: rows(size, bytes) };
}

/** The images in the stylesheet, in its order. */
export const IMAGES = SCALES.flatMap((scale) => [
  { name: `the edge at ${scale}x`, ...edge(scale) },
  { name: `the linen at ${scale}x`, ...linen(scale) },
]);

/** `bytes` in `size` rows, each after a filter byte (none). */
function rows(size, bytes) {
  const width = bytes.length / size;
  return Buffer.from(Array.from({ length: size }, (_, y) => [0, ...bytes.slice(y * width, (y + 1) * width)]).flat());
}

function chunk(type, data) {
  const c = Buffer.alloc(12 + data.length);
  c.writeUInt32BE(data.length);
  c.write(type, 4);
  data.copy(c, 8);
  c.writeUInt32BE(crc32(c.subarray(4, 8 + data.length)), 8 + data.length);
  return c;
}

export function png({ size, format, extra, rows }) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size);
  head.writeUInt32BE(size, 4);
  head.set(format, 8); // bits, and what they are
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    ...extra,
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const percent = (share) => `${+(100 * share).toFixed(3)}%`;
const ink = (tone) => `rgb(${tone > 0 ? '255 255 255' : '0 0 0'} / ${+Math.abs(tone).toFixed(3)})`;
/** The Joint beside the spine: right of it, or left (`side` -1), where the light falls on its other wall. */
const gradient = (side) => {
  const stops = jointStops(side).map(([at, tone]) => `${ink(tone)} ${percent(at)}`);
  return `linear-gradient(\n    ${['90deg', ...stops].join(',\n    ')}\n  )`;
};

/** The stylesheet, with `image(i)` as the base64 of each of IMAGES' PNG. */
export function css(image = (i) => png(IMAGES[i]).toString('base64')) {
  const images = (scale, indent) => {
    const at = 2 * SCALES.indexOf(scale);
    const url = (i) => `url('data:image/png;base64,${image(i)}')`;
    return `--board-edge: ${url(at)}\n${indent}  ${EDGE_SLICE * scale};\n${indent}--board-linen: ${url(at + 1)};`;
  };
  return `/* Made by scripts/board-look.mjs: change the look in page-curl's look.ts, then run it. */
:root {
  /* a \`box-shadow\` is half as black at its box's edge */
  --pages-shadow: 0 0 ${PAGES_SHADOW.blur}px rgb(0 0 0 / ${2 * PAGES_SHADOW.black});
  /* the Joint, right of the spine and left of it, and its place from the spine and its width, shares of the Cover's width */
  --joint: ${gradient(1)};
  --joint-left: ${gradient(-1)};
  --joint-from: ${+(JOINT.centre - JOINT.half).toFixed(4)};
  --joint-width: ${2 * JOINT.half};
  /* a \`border-image\`, for a border this wide; its cut is in the image's own px */
  --board-edge-width: ${EDGE_SLICE}px;
  /* the linen's tile, this wide */
  --board-linen-size: ${LINEN.threads}px;
  ${images(1, '  ')}

  @media (resolution > 1x) {
    ${images(2, '    ')}
  }

  @media (resolution > 2x) {
    ${images(3, '    ')}
  }
}
`;
}

if (import.meta.main) writeFileSync(FILE, css());
