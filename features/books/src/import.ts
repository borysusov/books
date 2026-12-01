import { execFile } from 'node:child_process';
import { access, copyFile, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { bookJsonSchema } from './manifest.ts';

const run = promisify(execFile);
const DPI = 600;
const px = (pt: number) => Math.round((pt / 72) * DPI);
const mm = (pt: number) => ((pt / 72) * 25.4).toFixed(1);

/** Run a Poppler tool, turning "not installed" into how to install it. */
async function poppler(tool: string, args: string[]): Promise<string> {
  try {
    return (await run(tool, args, { maxBuffer: 1 << 24 })).stdout;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT')
      throw new Error(`${tool} not found: install Poppler (macOS: brew install poppler; Debian/Ubuntu: apt-get install poppler-utils)`);
    throw e;
  }
}

/**
 * Turn a Print PDF into a Book folder of Originals (spec #39): the first PDF page is the Cover, the
 * middle pages are Spreads split into two Pages, the last is the Back cover. Every Page is rendered by
 * Poppler at 600 dpi to exactly the trim size, bleed cropped evenly from the centre, into a fresh
 * `pages/001.png … NNN.png`. The PDF is copied to `print.pdf`, and `book.json` is written with default
 * details only when absent.
 */
export async function importPrintPdf(pdf: string, bookDir: string): Promise<void> {
  // CropBox, the box pdftoppm renders with -cropbox; it falls back to the MediaBox.
  const sizes = [...(await poppler('pdfinfo', ['-f', '1', '-l', '100000', pdf])).matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/gm)].map(
    (m) => ({ w: Number(m[1]), h: Number(m[2]) }),
  );
  const [coverSize, ...rest] = sizes;
  const spreads = rest.slice(0, -1);
  if (!coverSize || !spreads.length) throw new Error(`${pdf} has no Spreads: a Print PDF is a Cover, Spreads, then a Back cover`);
  spreads.forEach((s, i) => {
    const ratio = s.w / coverSize.w;
    if (ratio < 1.5 || ratio > 2.5)
      throw new Error(`page ${i + 2} is not a Spread: ${mm(s.w)} × ${mm(s.h)} mm, the Cover is ${mm(coverSize.w)} mm wide`);
  });

  // TrimBox is unreliable in these PDFs, so the trim comes from the narrowest Spread.
  const narrowest = spreads.reduce((a, b) => (b.w < a.w ? b : a));
  const trim = { w: narrowest.w / 2, h: narrowest.h };
  const page = { w: px(trim.w), h: px(trim.h) };

  // Each PDF page's target, in pt, and the Pages it becomes: x offsets in px from the target's left edge.
  const plan = sizes.map((size, i) => {
    const isSpread = i > 0 && i < sizes.length - 1;
    const target = { w: isSpread ? 2 * trim.w : trim.w, h: trim.h };
    if (size.w < target.w - 0.01 || size.h < target.h - 0.01)
      throw new Error(`page ${i + 1} (${mm(size.w)} × ${mm(size.h)} mm) is smaller than its target ${mm(target.w)} × ${mm(target.h)} mm`);
    // A split Spread keeps each Page's outer edge; the rounding pixel goes at the gutter.
    return { size, target, xs: isSpread ? [0, px(target.w) - page.w] : [0] };
  });

  const slug = basename(resolve(bookDir));
  const jsonPath = join(bookDir, 'book.json');
  const hasJson = (p: string) => access(p).then(() => true, () => false);
  let details: string | undefined;
  if (!(await hasJson(jsonPath))) {
    const parent = dirname(resolve(bookDir));
    const siblings = (await readdir(parent, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && e.name !== slug);
    const shelfOrder = (await Promise.all(siblings.map((e) => hasJson(join(parent, e.name, 'book.json'))))).filter(Boolean).length;
    const parsed = bookJsonSchema.safeParse({
      ...{ id: slug, slug, title: slug, language: 'ru', layout: 'spread', previewCount: 2, status: 'published' },
      ...{ titleTranslation: {}, description: {}, shelfOrder },
    });
    if (!parsed.success) throw new Error(`cannot make book.json for ${bookDir}:\n${z.prettifyError(parsed.error)}`);
    details = JSON.stringify(parsed.data, null, 2) + '\n';
  }

  const pagesDir = join(bookDir, 'pages');
  await rm(pagesDir, { recursive: true, force: true });
  await mkdir(pagesDir, { recursive: true });
  let n = 0;
  for (const [i, { size, target, xs }] of plan.entries()) {
    // Bleed is cropped evenly from the centre.
    const left = px((size.w - target.w) / 2);
    const top = px((size.h - target.h) / 2);
    for (const x of xs) {
      const out = join(pagesDir, String(++n).padStart(3, '0'));
      // One Page at a time, rendered straight to its crop: a whole 600 dpi Spread is ~51 MP.
      const crop = ['-x', `${left + x}`, '-y', `${top}`, '-W', `${page.w}`, '-H', `${page.h}`];
      await poppler('pdftoppm', ['-cropbox', '-r', `${DPI}`, '-f', `${i + 1}`, '-l', `${i + 1}`, ...crop, '-png', '-singlefile', pdf, out]);
    }
  }

  const printPath = join(bookDir, 'print.pdf');
  if (resolve(pdf) !== resolve(printPath)) await copyFile(pdf, printPath);
  if (details) await writeFile(jsonPath, details);
  console.log(`imported ${n} Pages (${page.w} × ${page.h} px) into ${bookDir}`);
}
