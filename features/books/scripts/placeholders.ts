// Usage: node scripts/placeholders.ts <placeholder-svg-dir> <originals-dir>
// Writes the placeholder Book folders (`<originals-dir>/<slug>/book.json` + `pages/`), and `site.json`, from the SVGs
// `page-curl-placeholders` generated (placeholder-00 is the Cover). Placeholders only: real Books
// never go in this repo.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bookJsonSchema, siteJsonSchema } from '../src/index.ts';

const [svgDir, originalsDir] = process.argv.slice(2);
if (!svgDir || !originalsDir) throw new Error('usage: placeholders.ts <placeholder-svg-dir> <originals-dir>');
const svgs = (await readdir(svgDir)).filter((f) => /^placeholder-\d+\.svg$/.test(f));

// `cover`: the Cover's background, so each Book gets its own tone (#73): a dark, a mid and a light one; `spine`: a band
// along the Cover's spine, 14% of its width, which the Board takes at the spine (#208); the light one has none
const BOOKS = [
  { slug: 'placeholder-one', language: 'ru', layout: 'single', previewCount: 2, title: 'Книга-заглушка', cover: '#1f5f8b', spine: '#d9a441' },
  { slug: 'placeholder-two', language: 'be', layout: 'spread', previewCount: 2, title: 'Кніга-заглушка', cover: '#6b8e4e', spine: '#c4572a' },
  { slug: 'placeholder-three', language: 'ru', layout: 'single', previewCount: 3, title: 'Ещё одна заглушка', cover: '#ead9a0' },
] as const;

for (const [i, book] of BOOKS.entries()) {
  const { cover, spine, ...b }: typeof book & { spine?: string } = book;
  const dir = join(originalsDir, b.slug);
  await mkdir(join(dir, 'pages'), { recursive: true });
  const details = bookJsonSchema.parse({
    id: `b${i + 1}`,
    ...b,
    status: 'published',
    // placeholder-three has no Translated title, so its Title rows differ from placeholder-two's (#253)
    titleTranslation: b.slug === 'placeholder-three' ? {} : { en: `Placeholder Book ${i + 1}` },
    description: { en: 'A placeholder Book for development.', ru: 'Книга-заглушка для разработки.' },
    shelfOrder: i,
  });
  await writeFile(join(dir, 'book.json'), JSON.stringify(details, null, 2) + '\n');
  for (const [n, f] of svgs.sort().entries()) {
    // placeholder-one's Cover original is declared at twice the size (the drawing is vector), so it alone also gets
    // a 4096 px copy (one, as AVIF at that size is slow); its Pages stop at 2048. placeholder-three's Cover is 4%
    // wider than its Pages, as a Print PDF Cover with art past the trim comes out of the import (#67).
    const scale = n === 0 && b.slug === 'placeholder-one' ? 2 : 1;
    const wider = n === 0 && b.slug === 'placeholder-three' ? 1.04 : 1;
    const drawn = await readFile(join(svgDir, f), 'utf8');
    const coloured = drawn.replace('#1f5f8b', cover).replace('</svg>', spine ? `<rect width="14%" height="100%" fill="${spine}"/>\n</svg>` : '</svg>');
    const svg = (n === 0 ? coloured : drawn).replace(
      /width="(\d+)" height="(\d+)"/,
      (_, w: string, h: string) =>
        `width="${Math.round(scale * wider * Number(w))}" height="${scale * Number(h)}"${wider === 1 ? '' : ' preserveAspectRatio="none"'}`,
    );
    await writeFile(join(dir, 'pages', f), svg);
  }
}
// a placeholder Podcasts link URL, so the link shows in development and e2e; the real one is never in this repo (#115)
await writeFile(join(originalsDir, 'site.json'), JSON.stringify(siteJsonSchema.parse({ podcastsUrl: 'https://example.com/podcasts' }), null, 2) + '\n');
console.log(`wrote ${BOOKS.length} placeholder Book folders and site.json to ${originalsDir}`);
