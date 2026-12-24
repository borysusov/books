// One placeholder page (SVG): a grid, a large page number, small text and hairlines, so sharpness and distortion are
// easy to judge. It is drawn in the shape it is given, so nothing is stretched: the grid cells stay square and the
// circle round on any shape (#331). SVG is rasterised at the exact device-pixel size it is shown at.

/** The Cover's colours the drawing was first made for: white ink on a dark blue. */
export const DARK_COVER = {
  background: '#1f5f8b',
  ink: '#ffffff',
  grid: '#3f7fab',
  major: '#6fa3c7',
  ring: '#ffd166',
};

const PAGE = {
  background: '#fffdf8',
  ink: '#1a1a1a',
  grid: '#d9e2ea',
  major: '#9fb3c4',
  ring: '#d1495b',
  cross: '#00798c',
};

// the design's own size: a 3:4 portrait picture-book page; every size below is scaled from it
const BASE_W = 1536;
const BASE_H = 2048;

const ru = 'Жили-были дед да баба. Была у них курочка Ряба.';
const en = 'The quick brown fox jumps over the lazy dog. 0123456789';

/**
 * @param {number} n the page number; 0 is the Cover
 * @param {{ width: number, height: number, pixelWidth?: number, pixelHeight?: number,
 *   cover?: { background: string, ink: string, grid: string, major: string, ring: string }, label?: string }} options
 *   `width` × `height`: the drawing's own units; `pixelWidth` × `pixelHeight`: the size the SVG declares (the same
 *   shape, say twice the units for a larger copy; defaults to the units); `cover`: the Cover's colours; `label`: the large word or number
 *   in place of the Page's own (the Back cover is drawn as a Cover with another one).
 * @returns {string}
 */
export function placeholderPage(
  n,
  { width: W, height: H, pixelWidth = W, pixelHeight = H, cover = DARK_COVER, label: own },
) {
  const isCover = n === 0;
  const c = isCover ? { ...cover, cross: cover.ring } : PAGE;
  const ink = c.ink;
  const label = own ?? (isCover ? 'COVER' : String(n));
  // the design fits the shape: one scale for both directions, so nothing is squashed
  const f = Math.min(W / BASE_W, H / BASE_H);
  const z = (v) => Math.round(v * f * 100) / 100;
  const body = [];
  for (let i = 0; i < 6; i++) body.push(i % 2 ? en : ru);
  const cy = H * 0.42;
  // The outline sits a few px in from the edge: the seed clears a dark line right at a Page's edge (#296).
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelWidth}" height="${pixelHeight}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${c.background}"/>
${grid(W, H, z(BASE_W / 20), c.grid, c.major)}
<circle cx="${W / 2}" cy="${cy}" r="${z(BASE_W * 0.36)}" fill="none" stroke="${c.ring}" stroke-width="6"/>
<line x1="0" y1="0" x2="${W}" y2="${H}" stroke="${c.cross}" stroke-width="3"/>
<line x1="${W}" y1="0" x2="0" y2="${H}" stroke="${c.cross}" stroke-width="3"/>
<text x="${W / 2}" y="${cy + z(isCover ? 90 : 300)}" font-size="${z(isCover ? 260 : 860)}" text-anchor="middle" fill="${ink}" font-family="Helvetica, Arial, sans-serif" font-weight="700">${label}</text>
${isCover ? text(W / 2 - z(330), H * 0.57, z(110), ['Placeholder', 'Book'], ink) : ''}
${text(z(70), H * 0.7, z(33), body.slice(0, 3), ink)}
${text(z(70), H * 0.79, z(27), body.slice(3), ink)}
${text(z(70), H * 0.88, z(21), [en, ru], ink)}
${hairlines(W / 2, H * 0.92, f, ink)}
<text x="${z(40)}" y="${z(80)}" font-size="${z(48)}" fill="${ink}" font-family="Helvetica, Arial, sans-serif">${label} · TL</text>
<text x="${W - z(40)}" y="${z(80)}" font-size="${z(48)}" text-anchor="end" fill="${ink}" font-family="Helvetica, Arial, sans-serif">TR · ${label}</text>
<text x="${z(40)}" y="${H - z(40)}" font-size="${z(48)}" fill="${ink}" font-family="Helvetica, Arial, sans-serif">${label} · BL</text>
<text x="${W - z(40)}" y="${H - z(40)}" font-size="${z(48)}" text-anchor="end" fill="${ink}" font-family="Helvetica, Arial, sans-serif">BR · ${label}</text>
<rect x="7.5" y="7.5" width="${W - 15}" height="${H - 15}" fill="none" stroke="${ink}" stroke-width="3"/>
</svg>
`;
}

/** Square cells of `step`, every fifth line a major one. */
function grid(W, H, step, color, major) {
  let s = '';
  for (let x = 0, i = 0; x <= W + 0.1; x += step, i++) {
    const v = x.toFixed(2);
    s += `<line x1="${v}" y1="0" x2="${v}" y2="${H}" stroke="${i % 5 ? color : major}" stroke-width="${i % 5 ? 2 : 3}"/>`;
  }
  for (let y = 0, i = 0; y <= H + 0.1; y += step, i++) {
    const v = y.toFixed(2);
    s += `<line x1="0" y1="${v}" x2="${W}" y2="${v}" stroke="${i % 5 ? color : major}" stroke-width="${i % 5 ? 2 : 3}"/>`;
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

/** Bars and lines centred on `cx`, between the bottom corners' labels. */
function hairlines(cx, y, f, fill) {
  // the bars and gaps stay whole pixels wide, as they test sharpness; only how many fit shrinks with the shape
  const count = Math.round(40 * f);
  const x = Math.round(cx - (count * 6 + 20 + 240) / 2);
  let s = '';
  for (let i = 0; i < count; i++)
    s += `<rect x="${x + i * 6}" y="${y}" width="3" height="${count * 3}" fill="${fill}"/>`;
  for (let i = 0; i < count; i++)
    s += `<rect x="${x + count * 6 + 20}" y="${y + i * 3}" width="240" height="1" fill="${fill}" opacity="${i % 2 ? 0 : 1}"/>`;
  return s;
}
