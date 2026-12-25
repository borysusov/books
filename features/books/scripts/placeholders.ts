// Usage: node scripts/placeholders.ts <originals-dir>
// Writes the placeholder Book folders (`<originals-dir>/<slug>/book.json` + `pages/` + `pastedown.svg` + `back-cover.svg`), and `site.json`, in
// the shapes of the real Books from `shapes.json` (scripts/shapes.ts, #272): Preview length, Page, Cover and Back cover size, empty
// text fields, Paper tint. Each Page (placeholder-00 is the Cover), the Pastedown and the Back cover is an SVG drawn in its Book's own
// shape, so nothing is stretched (#331). Placeholders only: real Books never go in this repo.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { placeholderPage, type PlaceholderCover } from '@books/page-curl/placeholders';
import { bookJsonSchema, siteJsonSchema, type BookJson, type Crop } from '../src/index.ts';

const [originalsDir] = process.argv.slice(2);
if (!originalsDir) throw new Error('usage: placeholders.ts <originals-dir>');
type Shape = {
  previewCount: number;
  pages: number;
  cover: [number, number];
  page: [number, number];
  backCover: [number, number];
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
    'Её описание занимает несколько абзацев, чтобы проверить, как информация о книге набрана по образцу печатной страницы: ровный левый край, слова без переносов и абзацный отступ у каждого абзаца, кроме первого.',
    'Этот текст не относится ни к одной настоящей книге; настоящие описания владельцы пишут в режиме редактирования.',
  ].join('\n'),
  be: [
    'Кніга-заглушка для распрацоўкі.',
    'Яе апісанне займае некалькі абзацаў, каб праверыць, як інфармацыя пра кнігу набрана па ўзоры друкаванай старонкі: роўны левы край, словы без пераносаў і абзацны водступ у кожнага абзаца, акрамя першага.',
    'Гэты тэкст не належыць ніводнай сапраўднай кнізе; сапраўдныя апісанні ўладальнікі пішуць у рэжыме рэдагавання.',
  ].join('\n'),
  pl: [
    'Książka zastępcza do prac nad stroną.',
    'Jej opis zajmuje kilka akapitów, aby sprawdzić, czy informacje o książce są złożone jak drukowana strona: równy lewy brzeg, słowa bez dzielenia i wcięcie na początku każdego akapitu oprócz pierwszego.',
    'Ten tekst nie należy do żadnej prawdziwej książki; prawdziwe opisy właściciele piszą w trybie edycji.',
  ].join('\n'),
  en: [
    'A placeholder Book for development.',
    'Its description runs over several paragraphs, so the Book info can be checked the way a printed page is set: a straight left edge, no split words and an indent at the start of every paragraph but the first.',
    'None of this text belongs to a real Book; the real descriptions are written by the Owners in Edit mode.',
  ].join('\n'),
};
const shapes: Shape[] = JSON.parse(await readFile(new URL('../shapes.json', import.meta.url), 'utf8'));
// One placeholder per shape, in Shelf order: the real Books are final (#272).
// `cover`: the Cover's colours, so each Book gets its own tone (#73): a dark, a mid and a light one, each with ink, grid
// and ring that read on it (#331); `spine`: a band along the Cover's spine, 14% of its width, which the Board takes at
// the spine (#208), and along the Back cover's, on its right; the light one has none; `back`: the Back cover's colours
// where they are its own (#468).
const BOOKS: {
  slug: string;
  language: 'ru' | 'be';
  title: string;
  cover: PlaceholderCover;
  back?: PlaceholderCover;
  spine?: string;
}[] = [
  {
    slug: 'placeholder-one',
    language: 'ru',
    title: 'Книга-заглушка',
    cover: { background: '#1f5f8b', ink: '#ffffff', grid: '#3f7fab', major: '#6fa3c7', ring: '#ffd166' },
    back: { background: '#7d3f6b', ink: '#ffffff', grid: '#a0628e', major: '#c493b5', ring: '#ffd166' },
    spine: '#d9a441',
  },
  {
    slug: 'placeholder-two',
    language: 'be',
    title: 'Кніга-заглушка',
    cover: { background: '#6b8e4e', ink: '#1a1a1a', grid: '#4a6935', major: '#2a3d1f', ring: '#2a3d1f' },
    back: { background: '#e3b04b', ink: '#1a1a1a', grid: '#a87c22', major: '#6e4f10', ring: '#2a3d1f' },
    spine: '#c4572a',
  },
  {
    slug: 'placeholder-three',
    language: 'ru',
    title: 'Ещё одна заглушка',
    cover: { background: '#ead9a0', ink: '#1a1a1a', grid: '#b39a52', major: '#8a7231', ring: '#9e2a2b' },
  },
];

/**
 * A placeholder's Crops (#470): its texts and ring lie in the middle. A wide Page shows less of its width; one of its Pages
 * has two Crops, left then right. The first Page's has its spare height below, the second's keeps its left edge.
 */
const cropsFor = (pages: number, wide: boolean): BookJson['crops'] =>
  Object.fromEntries(
    Array.from({ length: pages }, (_, i): [number, Crop[]] => {
      const crop = wide ? { from: 0.22, to: 0.78 } : { from: 0.06, to: 0.94 };
      if (i === 0) return [1, [{ ...crop, spareAbove: 0.25 }]];
      if (i === 1) return [2, [{ from: 0, to: 0.4, keep: 'left' }]];
      if (wide && i === 4)
        return [
          5,
          [
            { from: 0, to: 0.5, keep: 'left' },
            { from: 0.5, to: 1, keep: 'right' },
          ],
        ];
      return [i + 1, [crop]];
    }),
  );

/** The texts of a placeholder's Cover, Pages and Back cover for a screen reader (#438); the first Page has no printed words. */
function pageTexts(language: 'ru' | 'be', title: string, pages: number): BookJson['texts'] {
  const { page, back } = {
    ru: { page: 'Текст-заглушка страницы', back: 'Текст-заглушка на обороте.' },
    be: { page: 'Тэкст-заглушка старонкі', back: 'Тэкст-заглушка на адвароце.' },
  }[language];
  const alt = (n: number | string) => ({
    ru: `Рисунок-заглушка ${n}: сетка и круг.`,
    be: `Малюнак-заглушка ${n}: сетка і круг.`,
    pl: `Ilustracja zastępcza ${n}: siatka i koło.`,
    en: `Placeholder picture ${n}: a grid and a ring.`,
  });
  const inside = Array.from({ length: pages }, (_, i) => i + 1).map((n) => [
    `p${n}`,
    { alt: alt(n), ...(n > 1 && { words: `${page} ${n}.` }) },
  ]);
  return {
    cover: { alt: alt(0), words: title },
    ...Object.fromEntries(inside),
    'back-cover': { alt: alt('BACK'), words: back },
  };
}

/** A placeholder Pastedown (#424): a sky, a hill and flowers all over, as busy as the real art, in its Book's own shape. */
function pastedown(width: number, height: number, { background, ring }: PlaceholderCover, mirrored = false) {
  const petals = [0, 72, 144, 216, 288]
    .map((a) => `<ellipse cy="-26" rx="13" ry="24" transform="rotate(${a})"/>`)
    .join('');
  const step = 170;
  const flowers = Array.from({ length: Math.ceil(width / step) * Math.ceil(height / step) }, (_, i) => {
    const row = Math.floor(i / Math.ceil(width / step));
    const x = (i % Math.ceil(width / step)) * step + (row % 2 ? 130 : 45);
    return `<g transform="translate(${x} ${row * step + 80})" fill="${['#ffffff', ring, '#e4572e'][(i + row) % 3]}">${petals}<circle r="11" fill="#1a1a1a"/></g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="#bfe3f2"/>
<g${mirrored ? ` transform="translate(${width} 0) scale(-1 1)"` : ''}>
<ellipse cx="${width / 2}" cy="${height}" rx="${width}" ry="${height * 0.62}" fill="${background}"/>
${flowers.join('\n')}
</g>
</svg>
`;
}

for (const [i, book] of BOOKS.entries()) {
  const { cover, back: backColours = cover, spine, ...b } = book;
  const shape = shapes[i]!;
  const dir = join(originalsDir, b.slug);
  await mkdir(join(dir, 'pages'), { recursive: true });
  const details = bookJsonSchema.parse({
    id: `b${i + 1}`,
    ...b,
    status: 'published',
    previewCount: shape.previewCount,
    titleTranslation: Object.fromEntries(shape.titleTranslation.map((l) => [l, `Placeholder Book ${i + 1}`])),
    description: Object.fromEntries(shape.description.map((l) => [l, DESCRIPTION[l]])),
    ...(shape.paperTint && { paperTint: shape.paperTint }),
    crops: cropsFor(shape.pages, shape.page[0] > shape.page[1]),
    shelfOrder: i,
    texts: pageTexts(b.language, b.title, 2 * shape.previewCount),
  });
  await writeFile(join(dir, 'book.json'), JSON.stringify(details, null, 2) + '\n');
  // the real sizes scaled so the Pages' long side is 2048 px, the largest Web copy most Pages get
  const fit = 2048 / Math.max(...shape.page);
  for (let n = 0; n <= shape.pages; n++) {
    // placeholder-one's Cover original is declared at twice the size (the drawing is vector), so it alone also gets
    // a 4096 px copy (one, as AVIF at that size is slow); its Pages stop at 2048.
    const k = n === 0 && b.slug === 'placeholder-one' ? 2 : 1;
    const [w, h] = n === 0 ? shape.cover : shape.page;
    // drawn in whole units at the 2048 px size, declared at k times that, so its units stay square
    const [width, height] = [Math.round(fit * w), Math.round(fit * h)];
    const drawn = placeholderPage(n, {
      width,
      height,
      pixelWidth: k * width,
      pixelHeight: k * height,
      ...(n === 0 && { cover }),
    });
    const svg =
      n === 0 && spine ? drawn.replace('</svg>', `<rect width="14%" height="100%" fill="${spine}"/>\n</svg>`) : drawn;
    await writeFile(join(dir, 'pages', `placeholder-${String(n).padStart(2, '0')}.svg`), svg);
  }
  const [width, height] = shape.page.map((v) => Math.round(fit * v)) as [number, number];
  await writeFile(join(dir, 'pastedown.svg'), pastedown(width, height, cover));
  // one Book has the real ones' endpaper: a picture across its first Spread and its last, here mirrored at the spine (#459)
  if (b.slug === 'placeholder-three') {
    await writeFile(join(dir, 'pages', 'placeholder-01.svg'), pastedown(width, height, cover, true));
    await writeFile(join(dir, 'pages', 'placeholder-02.svg'), pastedown(width, height, cover));
  }
  // the Back cover, in its own colours or the Cover's, its spine on the right (#425)
  const [backW, backH] = shape.backCover.map((v) => Math.round(fit * v)) as [number, number];
  const back = placeholderPage(0, { width: backW, height: backH, cover: backColours, label: 'BACK' });
  await writeFile(
    join(dir, 'back-cover.svg'),
    spine ? back.replace('</svg>', `<rect x="86%" width="14%" height="100%" fill="${spine}"/>\n</svg>`) : back,
  );
}
// a placeholder logo, ~3.6 times as wide as tall like the real one: shapes, no letters, as the site title is its text alternative
const LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 100" fill="none" stroke="#1d1d1f" stroke-width="8"><path d="M10 10h80v80h-80zM190 90l45-80 45 80z"/><circle cx="140" cy="50" r="40"/><circle cx="315" cy="50" r="40"/></svg>';
// placeholder Podcasts and Instagram link URLs and logo, so they show in development and e2e; the real ones are never in this repo (#115, #408)
await writeFile(
  join(originalsDir, 'site.json'),
  JSON.stringify(
    siteJsonSchema.parse({
      podcastsUrl: 'https://example.com/podcasts',
      instagramUrl: 'https://example.com/instagram',
      logo: `data:image/svg+xml,${encodeURIComponent(LOGO)}`,
    }),
    null,
    2,
  ) + '\n',
);
console.log(`wrote ${BOOKS.length} placeholder Book folders and site.json to ${originalsDir}`);
