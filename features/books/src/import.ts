import { execFile } from 'node:child_process';
import { access, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { bookJsonSchema, type BookJson } from './manifest.ts';

const run = promisify(execFile);
const DPI = 600;
const px = (pt: number) => Math.round((pt / 72) * DPI);
const mm = (pt: number) => ((pt / 72) * 25.4).toFixed(1);
const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

/** Run a Poppler tool, turning "not installed" into how to install it. */
async function poppler(tool: string, args: string[]): Promise<string> {
  try {
    return (await run(tool, args, { maxBuffer: 1 << 24 })).stdout;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT')
      throw new Error(
        `${tool} not found: install Poppler (macOS: brew install poppler; Debian/Ubuntu: apt-get install poppler-utils)`,
      );
    throw e;
  }
}

/** The Book's details: its `book.json`, or the defaults for a new Book folder (not yet written). */
async function bookDetails(bookDir: string): Promise<{ details: BookJson; isNew: boolean }> {
  const path = join(bookDir, 'book.json');
  const isNew = !(await exists(path));
  let json: unknown;
  if (isNew) {
    const slug = basename(resolve(bookDir));
    const parent = dirname(resolve(bookDir));
    const siblings = (await readdir(parent, { withFileTypes: true }).catch(() => [])).filter(
      (e) => e.isDirectory() && e.name !== slug,
    );
    const shelfOrder = (await Promise.all(siblings.map((e) => exists(join(parent, e.name, 'book.json'))))).filter(
      Boolean,
    ).length;
    const defaults = {
      id: slug,
      slug,
      title: slug,
      language: 'ru',
      previewCount: 5,
      status: 'published',
    };
    json = { ...defaults, titleTranslation: {}, description: {}, shelfOrder };
  } else json = JSON.parse(await readFile(path, 'utf8'));
  const parsed = bookJsonSchema.safeParse(json);
  if (!parsed.success) throw new Error(`invalid book.json for ${bookDir}:\n${z.prettifyError(parsed.error)}`);
  return { details: parsed.data, isNew };
}

/** A size in pt, as the PDF has it, or in px, as rendered. */
type Size = { w: number; h: number };

/** Every PDF page's size in pt: its CropBox, the box `render` draws, or the MediaBox without one. */
async function readPageSizes(pdf: string): Promise<Size[]> {
  const info = await poppler('pdfinfo', ['-f', '1', '-l', '100000', pdf]);
  for (const m of info.matchAll(/^Page\s+(\d+) rot:\s+(\d+)/gm))
    if (m[2] !== '0') throw new Error(`page ${m[1]} is rotated (${m[2]}°): export the Print PDF without page rotation`);
  return [...info.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/gm)].map((m) => ({
    w: Number(m[1]),
    h: Number(m[2]),
  }));
}

/** Stops the import at a middle page that is not a Spread: one is about as wide as the median page, a single Page half that. */
function checkSpreads(pdf: string, spreads: Size[]): void {
  if (!spreads.length) throw new Error(`${pdf} has no Spreads: a Print PDF is a Cover, Spreads, then a Back cover`);
  const typical = spreads.map((s) => s.w).sort((a, b) => a - b)[Math.floor(spreads.length / 2)]!;
  spreads.forEach((s, i) => {
    if (Math.abs(s.w / typical - 1) > 0.2)
      throw new Error(
        `page ${i + 2} is not a Spread: ${mm(s.w)} × ${mm(s.h)} mm, Spreads are about ${mm(typical)} mm wide`,
      );
  });
}

/** How one PDF page becomes Pages. */
type PagePlan = {
  size: Size;
  /** The part of it to keep, from its centre, in pt: what is left is bleed. */
  target: Size;
  /** The size of each Page, in px. */
  pageSize: Size;
  /** Where each Page starts, in px from the target's left edge. */
  pageOffsets: number[];
};

/** The plan for each PDF page, and the trim: every Page's size in px. */
function planPages(sizes: Size[]): { plan: PagePlan[]; trimPx: Size } {
  // TrimBox is unreliable in these PDFs, so the trim comes from the narrowest Spread.
  const narrowest = sizes.slice(1, -1).reduce((a, b) => (b.w < a.w ? b : a));
  const target = { w: narrowest.w, h: narrowest.h };
  const trimPx = { w: px(target.w / 2), h: px(target.h) };

  const plan = sizes.map((size, i) => {
    // The Cover and the Back cover are kept whole: past the trim they may carry art that wraps onto the spine, not bleed.
    if (i === 0 || i === sizes.length - 1)
      return { size, target: size, pageSize: { w: px(size.w), h: px(size.h) }, pageOffsets: [0] };
    if (size.w < target.w - 0.01 || size.h < target.h - 0.01)
      throw new Error(
        `page ${i + 1} (${mm(size.w)} × ${mm(size.h)} mm) is smaller than its target ${mm(target.w)} × ${mm(target.h)} mm`,
      );
    // Each Page of a Spread keeps its outer edge; the rounding pixel goes at the gutter.
    return { size, target, pageSize: trimPx, pageOffsets: [0, px(target.w) - trimPx.w] };
  });
  return { plan, trimPx };
}

/** Renders PDF page `i` from `offset` px in its target into `<out>.png`: one Page at a time, as a whole Spread is ~51 MP. */
async function render(pdf: string, plan: PagePlan[], i: number, offset: number, out: string): Promise<void> {
  const { size, target, pageSize } = plan[i]!;
  const left = px((size.w - target.w) / 2);
  const top = px((size.h - target.h) / 2);
  const crop = ['-x', `${left + offset}`, '-y', `${top}`, '-W', `${pageSize.w}`, '-H', `${pageSize.h}`];
  const only = ['-f', `${i + 1}`, '-l', `${i + 1}`];
  await poppler('pdftoppm', ['-cropbox', '-r', `${DPI}`, ...only, ...crop, '-png', '-singlefile', pdf, out]);
}

/**
 * Renders the Cover and the Preview Spreads into `pages/`, and the Pastedown and the Back cover beside it; how many Pages.
 * All go under temporary names first, so a failed import keeps the previous Pages.
 */
async function renderPages(pdf: string, plan: PagePlan[], previewSpreads: number, bookDir: string): Promise<number> {
  const pagesDir = join(bookDir, 'pages');
  const tmp = join(bookDir, 'pages.tmp');
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });

  const last = plan.length - 1;
  const beside = [
    { i: last - 1, offset: plan[last - 1]!.pageOffsets[1]!, name: 'pastedown' }, // the last Spread's right half
    { i: last, offset: 0, name: 'back-cover' },
  ];
  let n = 0;
  try {
    for (const [i, { pageOffsets }] of plan.slice(0, 1 + previewSpreads).entries())
      for (const offset of pageOffsets) await render(pdf, plan, i, offset, join(tmp, String(++n).padStart(3, '0')));
    for (const { i, offset, name } of beside) await render(pdf, plan, i, offset, join(bookDir, `${name}.tmp`));
  } catch (e) {
    await rm(tmp, { recursive: true, force: true });
    for (const { name } of beside) await rm(join(bookDir, `${name}.tmp.png`), { force: true });
    throw e;
  }

  await rm(pagesDir, { recursive: true, force: true });
  await rename(tmp, pagesDir);
  for (const { name } of beside) await rename(join(bookDir, `${name}.tmp.png`), join(bookDir, `${name}.png`));
  return n;
}

/**
 * Turns a Print PDF into a Book folder (spec #39): its first page is the Cover, the middle ones are Spreads, the last is
 * the Back cover. Only what the seed publishes is rendered, at 600 dpi: `pages/001.png …`, `pastedown.png` and
 * `back-cover.png`. The PDF is copied to `print.pdf`; `book.json` is written, with defaults, only when there is none.
 */
export async function importPrintPdf(pdf: string, bookDir: string): Promise<void> {
  const sizes = await readPageSizes(pdf);
  const spreads = sizes.slice(1, -1);
  checkSpreads(pdf, spreads);
  const { plan, trimPx } = planPages(sizes);

  const { details, isNew } = await bookDetails(bookDir);
  const previewSpreads = details.previewCount;
  if (spreads.length < previewSpreads)
    throw new Error(
      `${pdf} has ${spreads.length} Spread${spreads.length === 1 ? '' : 's'}, the Preview needs ${previewSpreads}`,
    );

  const count = await renderPages(pdf, plan, previewSpreads, bookDir);

  const printPath = join(bookDir, 'print.pdf');
  if (resolve(pdf) !== resolve(printPath)) await copyFile(pdf, printPath);
  if (isNew) await writeFile(join(bookDir, 'book.json'), JSON.stringify(details, null, 2) + '\n');
  console.log(
    `imported the Cover, ${previewSpreads} Preview Spreads, the Pastedown and the Back cover: ${count} Pages (${trimPx.w} × ${trimPx.h} px) into ${bookDir}`,
  );
}
