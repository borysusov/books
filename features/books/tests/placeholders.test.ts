// #331: each placeholder Cover and Page is drawn in its Book's own shape, not stretched from a 3:4 drawing, and the
// light Cover's ink, grid and ring read on its background. The script runs as the `placeholders` package script runs
// it, `scripts/placeholders.ts <originals-dir>`; the tests read the SVGs it writes into each Book folder.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PageImage } from '../src/index.ts';

const run = promisify(execFile);
const placeholdersScript = fileURLToPath(new URL('../scripts/placeholders.ts', import.meta.url));
const booksDir = fileURLToPath(new URL('..', import.meta.url));

type Shape = {
  previewCount: number;
  pages: number;
  cover: [number, number];
  page: [number, number];
  backCover: [number, number];
};
const SLUGS = ['placeholder-one', 'placeholder-two', 'placeholder-three'];
const LANDSCAPE = 'placeholder-three';
const LIGHT = 'placeholder-three'; // the light Cover
const DARK = 'placeholder-one'; // the dark Cover the drawing was made for

type El = { tag: string; attrs: Record<string, string>; fill?: string; stroke?: string };

/** The opening tags of an SVG, each with the fill and stroke it has or inherits from an enclosing `<g>`/`<svg>`. */
function elements(svg: string): El[] {
  const out: El[] = [];
  const stack: { fill?: string; stroke?: string }[] = [{}];
  for (const m of svg.matchAll(/<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g)) {
    const [, close, tag, rest, selfClose] = m;
    if (close) {
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of rest!.matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]!] = a[2]!;
    const style = Object.fromEntries(
      (attrs.style ?? '')
        .split(';')
        .map((s) => s.split(':').map((p) => p.trim()))
        .filter((p) => p.length === 2 && p[0]),
    ) as Record<string, string>;
    const parent = stack.at(-1)!;
    const fill = style.fill ?? attrs.fill ?? parent.fill;
    const stroke = style.stroke ?? attrs.stroke ?? parent.stroke;
    out.push({ tag: tag!, attrs, fill, stroke });
    if (!selfClose) stack.push({ fill, stroke });
  }
  return out;
}

const num = (s: string | undefined) => Number.parseFloat(s ?? 'NaN');

/** The root `<svg>`: its size, its viewBox, and how many px one user unit is across and down. */
function root(svg: string) {
  const el = elements(svg).find((e) => e.tag === 'svg')!;
  const width = num(el.attrs.width);
  const height = num(el.attrs.height);
  const vb = (el.attrs.viewBox ?? `0 0 ${width} ${height}`)
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return { el, width, height, vbW: vb[2]!, vbH: vb[3]!, sx: width / vb[2]!, sy: height / vb[3]! };
}

function luminance(colour: string): number {
  let hex = colour.trim().toLowerCase();
  if (hex === 'white') hex = '#ffffff';
  if (hex === 'black') hex = '#000000';
  if (/^#[0-9a-f]{3}$/.test(hex)) hex = '#' + [...hex.slice(1)].map((c) => c + c).join('');
  if (!/^#[0-9a-f]{6}$/.test(hex)) throw new Error(`unsupported colour in the test: ${colour}`);
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** The Cover's background: the first rect that fills the whole drawing. */
function background(svg: string): string {
  const { vbW, vbH, width, height } = root(svg);
  const full = (v: string | undefined, whole: number) =>
    v === '100%' || Math.abs(num(v) - whole) < 0.5 || Math.abs(num(v) - (whole === vbW ? width : height)) < 0.5;
  const rect = elements(svg).find(
    (e) =>
      e.tag === 'rect' &&
      num(e.attrs.x ?? '0') === 0 &&
      num(e.attrs.y ?? '0') === 0 &&
      full(e.attrs.width, vbW) &&
      full(e.attrs.height, vbH),
  );
  expect(rect?.fill, 'a rect filling the whole Cover').toBeTruthy();
  return rect!.fill!;
}

/** The axis-aligned `<line>`s: the grid. */
function gridLines(svg: string) {
  const lines = elements(svg).filter((e) => e.tag === 'line');
  const vertical = lines.filter((l) => num(l.attrs.x1) === num(l.attrs.x2) && num(l.attrs.y1) !== num(l.attrs.y2));
  const horizontal = lines.filter((l) => num(l.attrs.y1) === num(l.attrs.y2) && num(l.attrs.x1) !== num(l.attrs.x2));
  return { vertical, horizontal };
}

/** The usual gap between neighbouring grid lines (the last cell may be cut by the edge). */
function step(positions: number[]): number {
  const sorted = [...new Set(positions.map((p) => Math.round(p * 100) / 100))].sort((a, b) => a - b);
  const gaps = sorted.slice(1).map((p, i) => p - sorted[i]!);
  expect(gaps.length, 'grid lines').toBeGreaterThan(2);
  return gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!;
}

describe('placeholder Books (#331)', { timeout: 60_000 }, () => {
  let dir: string;
  let shapes: Shape[];
  const files = new Map<string, { name: string; svg: string }[]>();
  const pastedowns = new Map<string, string>();
  const backs = new Map<string, string>();

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'placeholders-'));
    const originals = join(dir, 'originals');
    await run(process.execPath, [placeholdersScript, originals], { cwd: booksDir });
    shapes = JSON.parse(await readFile(join(booksDir, 'shapes.json'), 'utf8'));
    for (const slug of SLUGS) {
      pastedowns.set(slug, await readFile(join(originals, slug, 'pastedown.svg'), 'utf8'));
      backs.set(slug, await readFile(join(originals, slug, 'back-cover.svg'), 'utf8'));
      const pages = join(originals, slug, 'pages');
      const names = (await readdir(pages)).filter((f) => f.endsWith('.svg')).sort();
      files.set(
        slug,
        await Promise.all(names.map(async (name) => ({ name, svg: await readFile(join(pages, name), 'utf8') }))),
      );
    }
  }, 60_000);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  const cover = (slug: string) => files.get(slug)![0]!.svg;

  it('gives each Book a Cover and its whole Preview, in the store too: 5 Spreads (#405)', async () => {
    const store = JSON.parse(await readFile(join(booksDir, 'placeholder-store/content/published.json'), 'utf8'));
    for (const [i, slug] of SLUGS.entries()) {
      const { previewCount, pages } = shapes[i]!;
      expect([previewCount, pages], slug).toEqual([5, 10]);
      expect(files.get(slug)!.length, slug).toBe(1 + pages);
      const book = store.books.find((b: { slug: string }) => b.slug === slug);
      expect([book.previewCount, book.pages.length], `${slug} in the store`).toEqual([previewCount, pages]);
    }
  });

  it('gives every Page a Crop and the edge colours of a phone, and one wide Page two Crops, in the store too (#470)', async () => {
    const store = JSON.parse(await readFile(join(booksDir, 'placeholder-store/content/published.json'), 'utf8'));
    const crops = SLUGS.map((slug) =>
      store.books
        .find((b: { slug: string }) => b.slug === slug)
        .pages.map((p: PageImage) => {
          expect(p.sides, slug).toHaveLength(2);
          expect(p.bars, slug).toHaveLength(p.crops!.length);
          return p.crops!.length;
        }),
    );
    const one = Array(10).fill(1);
    expect(crops).toEqual([one, one, one.with(4, 2)]);
  });

  it('draws each Cover and Page SVG in its Book shape, with no preserveAspectRatio="none"', () => {
    for (const [i, slug] of SLUGS.entries()) {
      const svgs = files.get(slug)!;
      expect(svgs.length, `${slug}: a Cover and Pages`).toBeGreaterThan(1);
      for (const [n, { name, svg }] of svgs.entries()) {
        const [w, h] = n === 0 ? shapes[i]!.cover : shapes[i]!.page;
        const r = root(svg);
        expect(svg, `${slug}/${name}`).not.toMatch(/preserveAspectRatio\s*=\s*"none"/);
        // the SVG's size has the Book's shape (rounded to whole px)…
        expect(r.width / r.height, `${slug}/${name}: size`).toBeCloseTo(w / h, 2);
        // …and so has the drawing inside it, so nothing is stretched or letterboxed
        expect(r.vbW / r.vbH, `${slug}/${name}: drawing`).toBeCloseTo(w / h, 2);
      }
    }
  });

  it("draws each Pastedown in its Book's Page shape, and the store has it (#424)", async () => {
    const store = JSON.parse(await readFile(join(booksDir, 'placeholder-store/content/published.json'), 'utf8'));
    for (const [i, slug] of SLUGS.entries()) {
      const [w, h] = shapes[i]!.page;
      const r = root(pastedowns.get(slug)!);
      expect(r.width / r.height, `${slug}: size`).toBeCloseTo(w / h, 2);
      expect(r.vbW / r.vbH, `${slug}: drawing`).toBeCloseTo(w / h, 2);
      const book = store.books.find((b: { slug: string }) => b.slug === slug);
      expect(book.pastedown?.variants.length, `${slug} in the store`).toBeGreaterThan(0);
    }
  });

  it('has one Book with an endpaper, the same picture on its first Spread and its last, as the real Books (#459)', async () => {
    const store = JSON.parse(await readFile(join(booksDir, 'placeholder-store/content/published.json'), 'utf8'));
    const has = SLUGS.filter((slug) => {
      const book = store.books.find((b: { slug: string }) => b.slug === slug);
      return book.pages[1].hash === book.pastedown.hash;
    });
    expect(has).toEqual([LANDSCAPE]);
  });

  it("draws each Back cover in its Book's own shape, not the Cover's picture, and the store has it (#425)", async () => {
    const store = JSON.parse(await readFile(join(booksDir, 'placeholder-store/content/published.json'), 'utf8'));
    for (const [i, slug] of SLUGS.entries()) {
      const [w, h] = shapes[i]!.backCover;
      const r = root(backs.get(slug)!);
      expect(r.width / r.height, `${slug}: size`).toBeCloseTo(w / h, 2);
      expect(backs.get(slug)).toContain('BACK');
      expect(backs.get(slug)).not.toContain('COVER');
      const book = store.books.find((b: { slug: string }) => b.slug === slug);
      expect(book.backCover?.variants.length, `${slug} in the store`).toBeGreaterThan(0);
    }
  });

  it('keeps the circle round and the grid cells square on the landscape Cover and Pages', () => {
    const endpaper = /-0[12]\.svg$/; // a drawing with no grid (#459)
    for (const { name, svg } of files.get(LANDSCAPE)!.filter((f) => !endpaper.test(f.name))) {
      const { sx, sy } = root(svg);
      const els = elements(svg);
      expect(
        els.some((e) => e.tag === 'ellipse'),
        `${name}: no ellipse`,
      ).toBe(false);
      expect(
        els.some((e) => /scale\(\s*[\d.]+\s*[ ,]\s*[\d.]+\s*\)/.test(e.attrs.transform ?? '')),
        `${name}: no uneven scale`,
      ).toBe(false);
      const circle = els.find((e) => e.tag === 'circle');
      expect(circle, `${name}: the circle`).toBeDefined();
      // as shown: the circle's width and height in px
      const r = num(circle!.attrs.r);
      expect(r * sx, `${name}: the circle is round`).toBeCloseTo(r * sy, 1);
      const { vertical, horizontal } = gridLines(svg);
      const across = step(vertical.map((l) => num(l.attrs.x1))) * sx;
      const down = step(horizontal.map((l) => num(l.attrs.y1))) * sy;
      expect(across / down, `${name}: grid cells are square`).toBeCloseTo(1, 2);
    }
  });

  it('gives the light Cover ink, grid and ring that contrast with its background', () => {
    const svg = cover(LIGHT);
    const bg = background(svg);
    const els = elements(svg);

    // the text (label, title, corner text, body): WCAG AA, 4.5:1
    const texts = els.filter((e) => e.tag === 'text');
    expect(texts.length, 'the Cover has text').toBeGreaterThan(0);
    for (const t of texts) {
      expect(t.fill, 'each text has a fill').toBeTruthy();
      expect(contrast(t.fill!, bg), `text ${t.fill} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }

    // the ring: WCAG AA for graphics, 3:1
    const ring = els.find((e) => e.tag === 'circle');
    expect(ring?.stroke, 'the ring').toBeTruthy();
    expect(contrast(ring!.stroke!, bg), `ring ${ring!.stroke} on ${bg}`).toBeGreaterThanOrEqual(3);

    // the grid reads at least as well as on the dark Cover it was drawn for: its faintest and its strongest lines
    const gridContrast = (s: string) => {
      const { vertical, horizontal } = gridLines(s);
      const b = background(s);
      return [...vertical, ...horizontal].map((l) => contrast(l.stroke!, b));
    };
    const light = gridContrast(svg);
    const dark = gridContrast(cover(DARK));
    expect(light.length, 'the light Cover has a grid').toBeGreaterThan(0);
    expect(Math.min(...light), 'faintest grid line').toBeGreaterThanOrEqual(Math.min(...dark));
    expect(Math.max(...light), 'strongest grid line').toBeGreaterThanOrEqual(Math.max(...dark));
  });
});
