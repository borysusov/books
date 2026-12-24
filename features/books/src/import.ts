import { execFile } from 'node:child_process';
import { access, copyFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { bookJsonSchema, previewPageLimit, type BookJson } from './manifest.ts';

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

/**
 * Turn a Print PDF into a Book folder (spec #39): the first PDF page is the Cover, the middle pages
 * are Spreads, the last is the Back cover. Only what seed publishes is rendered, by Poppler at 600 dpi:
 * the Cover, whole, and the Preview Spreads, each split into two Pages, into a fresh `pages/001.png …`,
 * the last Spread's right half, the Pastedown (#424), into `pastedown.png`, and the Back cover, whole (#425), into
 * `back-cover.png`. Pages and Pastedown are exactly the trim size, bleed cropped evenly from the centre. The PDF is copied to `print.pdf`, and `book.json`
 * is written with default details only when absent.
 */
export async function importPrintPdf(pdf: string, bookDir: string): Promise<void> {
  // CropBox, the box pdftoppm renders with -cropbox; it falls back to the MediaBox.
  const info = await poppler('pdfinfo', ['-f', '1', '-l', '100000', pdf]);
  const sizes = [...info.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/gm)].map((m) => ({
    w: Number(m[1]),
    h: Number(m[2]),
  }));
  for (const m of info.matchAll(/^Page\s+(\d+) rot:\s+(\d+)/gm))
    if (m[2] !== '0') throw new Error(`page ${m[1]} is rotated (${m[2]}°): export the Print PDF without page rotation`);

  const spreads = sizes.slice(1, -1);
  if (!spreads.length) throw new Error(`${pdf} has no Spreads: a Print PDF is a Cover, Spreads, then a Back cover`);
  // A Spread is about as wide as a typical (median) middle page; a single page is about half that.
  const typical = spreads.map((s) => s.w).sort((a, b) => a - b)[Math.floor(spreads.length / 2)]!;
  spreads.forEach((s, i) => {
    if (Math.abs(s.w / typical - 1) > 0.2)
      throw new Error(
        `page ${i + 2} is not a Spread: ${mm(s.w)} × ${mm(s.h)} mm, Spreads are about ${mm(typical)} mm wide`,
      );
  });

  // TrimBox is unreliable in these PDFs, so the trim comes from the narrowest Spread.
  const narrowest = spreads.reduce((a, b) => (b.w < a.w ? b : a));
  const trim = { w: narrowest.w / 2, h: narrowest.h };
  const page = { w: px(trim.w), h: px(trim.h) };

  // Each PDF page's target, in pt, the size of each Page it becomes, in px, and their x offsets in px from the
  // target's left edge. The Cover and the Back cover are kept whole: past the trim they may carry art that wraps
  // onto the spine of a hard cover, not bleed.
  const plan = sizes.map((size, i) => {
    if (i === 0 || i === sizes.length - 1)
      return { size, target: size, out: { w: px(size.w), h: px(size.h) }, xs: [0] };
    const target = { w: 2 * trim.w, h: trim.h };
    if (size.w < target.w - 0.01 || size.h < target.h - 0.01)
      throw new Error(
        `page ${i + 1} (${mm(size.w)} × ${mm(size.h)} mm) is smaller than its target ${mm(target.w)} × ${mm(target.h)} mm`,
      );
    // A split Spread keeps each Page's outer edge; the rounding pixel goes at the gutter.
    return { size, target, out: page, xs: [0, px(target.w) - page.w] };
  });

  const { details, isNew } = await bookDetails(bookDir);
  const previewSpreads = Math.ceil(previewPageLimit(details) / 2);
  if (spreads.length < previewSpreads)
    throw new Error(
      `${pdf} has ${spreads.length} Spread${spreads.length === 1 ? '' : 's'}, the Preview needs ${previewSpreads}`,
    );

  // Rendered into pages.tmp and swapped in at the end, so a failed import keeps the previous Pages.
  const pagesDir = join(bookDir, 'pages');
  const tmp = join(bookDir, 'pages.tmp');
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  /** Renders PDF page `i` from `x` px in its target into `<out>.png`, one Page at a time: a whole 600 dpi Spread is ~51 MP. */
  const render = async (i: number, x: number, out: string) => {
    const { size, target, out: o } = plan[i]!;
    // Bleed is cropped evenly from the centre (none on the Cover and the Back cover, whose target is their whole page).
    const left = px((size.w - target.w) / 2);
    const top = px((size.h - target.h) / 2);
    const crop = ['-x', `${left + x}`, '-y', `${top}`, '-W', `${o.w}`, '-H', `${o.h}`];
    const only = ['-f', `${i + 1}`, '-l', `${i + 1}`];
    await poppler('pdftoppm', ['-cropbox', '-r', `${DPI}`, ...only, ...crop, '-png', '-singlefile', pdf, out]);
  };
  // the Book's last two PDF pages, each beside the Pages folder: [PDF page, x, name]
  const last = plan.length - 1;
  const inside = [
    [last - 1, plan[last - 1]!.xs[1]!, 'pastedown'],
    [last, 0, 'back-cover'],
  ] as const;
  let n = 0;
  try {
    for (const [i, { xs }] of plan.slice(0, 1 + previewSpreads).entries())
      for (const x of xs) await render(i, x, join(tmp, String(++n).padStart(3, '0')));
    for (const [i, x, name] of inside) await render(i, x, join(bookDir, `${name}.tmp`));
  } catch (e) {
    await rm(tmp, { recursive: true, force: true });
    for (const [, , name] of inside) await rm(join(bookDir, `${name}.tmp.png`), { force: true });
    throw e;
  }
  await rm(pagesDir, { recursive: true, force: true });
  await rename(tmp, pagesDir);
  for (const [, , name] of inside) await rename(join(bookDir, `${name}.tmp.png`), join(bookDir, `${name}.png`));

  const printPath = join(bookDir, 'print.pdf');
  if (resolve(pdf) !== resolve(printPath)) await copyFile(pdf, printPath);
  if (isNew) await writeFile(join(bookDir, 'book.json'), JSON.stringify(details, null, 2) + '\n');
  console.log(
    `imported the Cover, ${previewSpreads} Preview Spreads, the Pastedown and the Back cover: ${n} Pages (${page.w} × ${page.h} px) into ${bookDir}`,
  );
}
