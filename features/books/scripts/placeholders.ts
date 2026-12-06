// Usage: node scripts/placeholders.ts <placeholder-svg-dir> <originals-dir>
// Writes the placeholder Book folders (`<originals-dir>/<slug>/book.json` + `pages/`), and `site.json`, from the SVGs
// `page-curl-placeholders` generated (placeholder-00 is the Cover), in the shapes of the real Books from `shapes.json`
// (scripts/shapes.ts, #272): Page and Cover size, empty text fields, Paper tint. Placeholders only: real Books never go
// in this repo.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bookJsonSchema, siteJsonSchema } from '../src/index.ts';

const [svgDir, originalsDir] = process.argv.slice(2);
if (!svgDir || !originalsDir) throw new Error('usage: placeholders.ts <placeholder-svg-dir> <originals-dir>');
const svgs = (await readdir(svgDir)).filter((f) => /^placeholder-\d+\.svg$/.test(f));
type Shape = {
  layout: 'single' | 'spread';
  previewCount: number;
  pages: number;
  cover: [number, number];
  page: [number, number];
  /** The Site languages that have the text. */
  titleTranslation: Locale[];
  description: Locale[];
  paperTint?: string;
};
type Locale = 'ru' | 'be' | 'pl' | 'en';
// several paragraphs, one per line, so the Book info shows its print-like setting (#297)
const DESCRIPTION = {
  ru: [
    'Книга-заглушка для разработки.',
    'Её описание занимает несколько абзацев, чтобы проверить, как информация о книге набрана по образцу печатной страницы: выключка по формату, автоматические переносы и абзацный отступ у каждого абзаца, кроме первого.',
    'Этот текст не относится ни к одной настоящей книге; настоящие описания владельцы пишут в режиме редактирования.',
  ].join('\n'),
  be: [
    'Кніга-заглушка для распрацоўкі.',
    'Яе апісанне займае некалькі абзацаў, каб праверыць, як інфармацыя пра кнігу набрана па ўзоры друкаванай старонкі: выраўноўванне па шырыні, аўтаматычныя пераносы і абзацны водступ у кожнага абзаца, акрамя першага.',
    'Гэты тэкст не належыць ніводнай сапраўднай кнізе; сапраўдныя апісанні ўладальнікі пішуць у рэжыме рэдагавання.',
  ].join('\n'),
  pl: [
    'Książka zastępcza do prac nad stroną.',
    'Jej opis zajmuje kilka akapitów, aby sprawdzić, czy informacje o książce są złożone jak drukowana strona: wyjustowane wiersze, automatyczne dzielenie wyrazów i wcięcie na początku każdego akapitu oprócz pierwszego.',
    'Ten tekst nie należy do żadnej prawdziwej książki; prawdziwe opisy właściciele piszą w trybie edycji.',
  ].join('\n'),
  en: [
    'A placeholder Book for development.',
    'Its description runs over several paragraphs, so the Book info can be checked the way a printed page is set: justified lines, hyphenated words and an indent at the start of every paragraph but the first.',
    'None of this text belongs to a real Book; the real descriptions are written by the Owners in Edit mode.',
  ].join('\n'),
};
const shapes: Shape[] = JSON.parse(await readFile(new URL('../shapes.json', import.meta.url), 'utf8'));
// One placeholder per shape, in Shelf order: the real Books are final (#272).
// `cover`: the Cover's background, so each Book gets its own tone (#73): a dark, a mid and a light one; `spine`: a band
// along the Cover's spine, 14% of its width, which the Board takes at the spine (#208); the light one has none.
const BOOKS = [
  { slug: 'placeholder-one', language: 'ru', title: 'Книга-заглушка', cover: '#1f5f8b', spine: '#d9a441' },
  { slug: 'placeholder-two', language: 'be', title: 'Кніга-заглушка', cover: '#6b8e4e', spine: '#c4572a' },
  { slug: 'placeholder-three', language: 'ru', title: 'Ещё одна заглушка', cover: '#ead9a0' },
] as const;

for (const [i, book] of BOOKS.entries()) {
  const { cover, spine, ...b }: typeof book & { spine?: string } = book;
  const shape = shapes[i]!;
  const dir = join(originalsDir, b.slug);
  await mkdir(join(dir, 'pages'), { recursive: true });
  const details = bookJsonSchema.parse({
    id: `b${i + 1}`,
    ...b,
    status: 'published',
    layout: shape.layout,
    previewCount: shape.previewCount,
    titleTranslation: Object.fromEntries(shape.titleTranslation.map((l) => [l, `Placeholder Book ${i + 1}`])),
    description: Object.fromEntries(shape.description.map((l) => [l, DESCRIPTION[l]])),
    ...(shape.paperTint && { paperTint: shape.paperTint }),
    shelfOrder: i,
  });
  await writeFile(join(dir, 'book.json'), JSON.stringify(details, null, 2) + '\n');
  // the real sizes scaled so the Pages' long side is 2048 px, the largest Web copy most Pages get
  const fit = 2048 / Math.max(...shape.page);
  for (const [n, f] of svgs
    .sort()
    .slice(0, 1 + shape.pages)
    .entries()) {
    // placeholder-one's Cover original is declared at twice the size (the drawing is vector), so it alone also gets
    // a 4096 px copy (one, as AVIF at that size is slow); its Pages stop at 2048.
    const scale = fit * (n === 0 && b.slug === 'placeholder-one' ? 2 : 1);
    const [w, h] = n === 0 ? shape.cover : shape.page;
    const drawn = await readFile(join(svgDir, f), 'utf8');
    const coloured = drawn
      .replace('#1f5f8b', cover)
      .replace('</svg>', spine ? `<rect width="14%" height="100%" fill="${spine}"/>\n</svg>` : '</svg>');
    // stretched to the shape: the drawing is 3:4, a landscape Page is not
    const svg = (n === 0 ? coloured : drawn).replace(
      /width="\d+" height="\d+"/,
      `width="${Math.round(scale * w)}" height="${Math.round(scale * h)}" preserveAspectRatio="none"`,
    );
    await writeFile(join(dir, 'pages', f), svg);
  }
}
// a placeholder Podcasts link URL, so the link shows in development and e2e; the real one is never in this repo (#115)
await writeFile(
  join(originalsDir, 'site.json'),
  JSON.stringify(siteJsonSchema.parse({ podcastsUrl: 'https://example.com/podcasts' }), null, 2) + '\n',
);
console.log(`wrote ${BOOKS.length} placeholder Book folders and site.json to ${originalsDir}`);
