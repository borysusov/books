import { z } from 'zod';

// The published manifest (docs/plan.md, "Data"). Everything in it is public, so the schema is strict:
// an unknown key (say, a private original's location) is rejected rather than passed through.

export const LOCALES = ['ru', 'be', 'pl', 'en'] as const;
export const BOOK_LANGUAGES = ['be', 'ru'] as const;
/** Long side of each web copy, in px. */
export const SIZES = [1024, 2048, 4096] as const;
/** Width of each Cover thumbnail for the Shelf, in px: a 176 CSS px slot at DPR 1 and 2–3. */
export const THUMB_WIDTHS = [256, 512] as const;
/**
 * Width of the Shelf thumbnail a Cover also gets, between 512 and its 1024 px long-side viewer copy, for a phone at
 * DPR 2 (#290). Made only when the Cover's smallest viewer copy is wider than this: a landscape Cover's always is, and a
 * portrait Cover's often is too (a 3:4 one is 768 wide, so it gets none).
 */
export const WIDE_THUMB_WIDTH = 768;

const l10n = z.partialRecord(z.enum(LOCALES), z.string().min(1));

/** A path in the public store, e.g. `/books/<slug>/<hash>-1024.webp`, or `<hash>-256w.webp` for a thumbnail. */
const publicPath = z.string().regex(/^\/books\/[a-z0-9-]+\/[0-9a-f]+-\d+w?\.(avif|webp)$/);

/** `#rrggbb` */
const colour = z.string().regex(/^#[0-9a-f]{6}$/);

const variant = z.strictObject({
  w: z.int().positive(),
  h: z.int().positive(),
  avif: publicPath,
  webp: publicPath,
});

/**
 * A Crop: the part of a Page a phone held upright shows, all its words inside (docs/plan.md "Book on a phone"). `from` and
 * `to` are shares of the Page's width, and may reach a little past it.
 */
export const cropSchema = z.strictObject({
  from: z.number(),
  to: z.number(),
  /** Where the Crop is taller than the Page: the share of the spare height above it; half without it. With a `column`, of what is cut too. */
  spareAbove: z.number().min(0).max(1).optional(),
  /** On a screen wider than the Crop, the side of it that stays at the screen's edge; without it the Crop is in the middle. */
  keep: z.enum(['left', 'right']).optional(),
  /** Where its words start and end, shares of the Page's height: a phone keeps them clear of the browser's bars and the back button. */
  wordsAt: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(),
  /**
   * Its column of words, shares of the Page's width: a phone starts every column at the same distance from its left edge
   * (`placeCrop`), and `from`, `to` and `keep` count only on a nearly square screen. `limit`: what the phone may show ends here, as the next column does not belong; else at the Page's end.
   */
  column: z.strictObject({ from: z.number().min(0), to: z.number(), limit: z.number().max(1).optional() }).optional(),
  /** The phone does not show this Crop; a Page whose every Crop is skipped is not on a phone, except sideways beside one that is. A desktop shows every Page. */
  skip: z.literal(true).optional(),
});
/** One, or for a wide Page two, shown one after the other. */
const crops = z.array(cropSchema).min(1).max(2);

export const pageImageSchema = z.strictObject({
  id: z.string().min(1),
  hash: z.string().regex(/^[0-9a-f]+$/),
  w: z.int().positive(),
  h: z.int().positive(),
  /** Web copies by long side (`SIZES`): the Book viewer's textures. */
  variants: z.array(variant).min(1),
  /** The Cover's Shelf thumbnails by width (`THUMB_WIDTHS`); absent on Pages and in a store seeded before them. */
  thumbs: z.array(variant).optional(),
  /** The main colour along the top and the bottom of each of the Page's Crops, or of the whole Page: a phone's strips and its browser bars take them. */
  bars: z
    .array(z.tuple([colour, colour]))
    .min(1)
    .optional(),
  /** The main colour along the Page's left and right side: the strips of a phone on its side. Absent on the Covers, as `bars`. */
  sides: z.tuple([colour, colour]).optional(),
  /** A Page's Crops; without them a phone shows it whole. */
  crops: crops.optional(),
  blurDataURL: z.string().startsWith('data:image/webp;base64,'),
  /** What the picture shows, per Site language, for a screen reader (#438). */
  alt: l10n.optional(),
  /** The words printed on it, in the Book language; absent where there are none. */
  words: z.string().min(1).optional(),
});

/** A Page's texts in `book.json`, by the id of its picture (`pageImageSchema`): `cover`, `p1`, `p2`, … and `back-cover`. */
const textsSchema = z.record(
  z.string().regex(/^(cover|p[1-9]\d*|back-cover)$/),
  z.strictObject({ alt: pageImageSchema.shape.alt, words: pageImageSchema.shape.words }),
);

const bookFields = z.strictObject({
  id: z.string().min(1),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  status: z.enum(['draft', 'published']),
  /** Book language. */
  language: z.enum(BOOK_LANGUAGES),
  /** Printed Title, in the Book language (ADR-0005). */
  title: z.string().min(1),
  /** Translated title per Site language. */
  titleTranslation: l10n,
  description: l10n,
  cover: pageImageSchema,
  /** Preview Pages only, in order; the Cover is not one of them. */
  pages: z.array(pageImageSchema),
  /** The Pastedown, the printed Book's last inside page: the End card's background (#424); absent in a store seeded before it. */
  pastedown: pageImageSchema.optional(),
  /** The Back cover: the Book closes on it after the End card (#425); absent in a store seeded before it, and the Book then stops at the End card. */
  backCover: pageImageSchema.optional(),
  /** Preview length, in Spreads. */
  previewCount: z.int().nonnegative(),
  /** Position on the Shelf, ascending. */
  shelfOrder: z.int().nonnegative(),
  updatedAt: z.iso.datetime(),
  /** The Cover's main colour, `#rrggbb`, set by the seed (the Board's left half, #468); absent in a store seeded before it. */
  tone: colour.optional(),
  /** The Back cover's, the same way: the right half of an open Book's Board (#468); absent without a Back cover, or in a store seeded before it. */
  backTone: colour.optional(),
  /** The band along the Cover's spine, set by the seed: its colour and its width as a share of the Cover's (the Board at the spine, #208). */
  spine: z.object({ colour, width: z.number().gt(0).max(0.5) }).optional(),
  /** The band on the Back cover: its width as a share of the Back cover's, which need not be the Cover's (#425). */
  backSpineWidth: z.number().gt(0).max(0.5).optional(),
  /** The side that band is on where it is not the spine's, the right. */
  backSpineSide: z.literal('left').optional(),
  buyUrl: z.url().optional(),
});

/** A Book as stored without `endpaper`, the drawn pattern's colours a store seeded before #424 still has. */
const withoutEndpaper = (book: unknown) => {
  if (typeof book !== 'object' || !book || !('endpaper' in book)) return book;
  const rest: Record<string, unknown> = { ...book };
  delete rest.endpaper;
  return rest;
};

const publicBook = bookFields
  // Privacy invariant (ADR-0004): past the Preview only the Pastedown and the Back cover are ever public.
  .refine((b) => b.pages.length <= previewPageLimit(b), {
    message: 'pages go beyond the Preview',
    path: ['pages'],
  });
export const bookSchema = z.preprocess(withoutEndpaper, publicBook);

/** A Book folder's `book.json`: the Book's details without its images and colours, which seed fills in. */
export const bookJsonSchema = bookFields
  .omit({
    cover: true,
    pages: true,
    pastedown: true,
    backCover: true,
    updatedAt: true,
    tone: true,
    backTone: true,
    spine: true,
    backSpineWidth: true,
    backSpineSide: true,
  })
  .extend({
    /** Paper tint, `#rrggbb`: the seed multiplies it into the Book's Web copies (#247). Not in the manifest: the images carry it. */
    paperTint: colour.optional(),
    /** Each Page's Crops by its number, the first after the Cover being 1; the seed puts them on the Pages. */
    crops: z.record(z.string().regex(/^[1-9]\d*$/), crops).optional(),
    /** A Page's left and right side colour chosen by eye, by its number, before the Paper tint; null: the seed takes it from the image. */
    sides: z.record(z.string().regex(/^[1-9]\d*$/), z.tuple([colour.nullable(), colour.nullable()])).optional(),
    /** The Pages' texts for a screen reader (#438); the seed puts each on its picture. */
    texts: textsSchema.optional(),
  });

/** `site.json` next to the Book folders, optional: the site-wide settings the seed copies into both documents. */
export const siteJsonSchema = z.strictObject({
  /** Where the Podcasts link under the Shelf goes; the Owner's real URL lives only there, never in this repo (#115). */
  podcastsUrl: z.url().optional(),
  /** Where the Instagram link in the © line goes; as with `podcastsUrl`, the real URL is never in this repo (#394). */
  instagramUrl: z.url().optional(),
  /** The publisher's logo, an SVG as a data URL, shown as the home screen's title; the real one is never in this repo (#408). */
  logo: z.string().startsWith('data:image/svg+xml').optional(),
});

/**
 * A content document as stored, which in a store not seeded since #78 has no site title yet: only the
 * seed reads with it, and fills the site title in. Everything else reads with `manifestSchema`.
 */
export const storedManifestSchema = z
  .strictObject({
    version: z.literal(1),
    /** Owner text on the home screen, per Site language (ADR-0008); `manifestSchema` requires the site title. */
    siteTitle: l10n.optional(),
    intro: l10n.optional(),
    /** Owner text on the End card, the same for every Book: a short note on how the Books were made. */
    endNote: l10n.optional(),
    /** Owner text at the bottom of the home screen: the publisher and the author. */
    copyright: l10n.optional(),
    /** Owner text of the Podcasts link under the Shelf; the link shows only with `podcastsUrl` too. */
    podcasts: l10n.optional(),
    /** Where the Podcasts link goes, one for every Site language: a setting, so it comes from the seed (`site.json`). */
    podcastsUrl: siteJsonSchema.shape.podcastsUrl,
    /** Where the Instagram link in the © line goes, a setting like `podcastsUrl`; without it there is no link. */
    instagramUrl: siteJsonSchema.shape.instagramUrl,
    /** The logo in place of the site title, a setting like `podcastsUrl`; without it the title is text. */
    logo: siteJsonSchema.shape.logo,
    books: z.array(bookSchema),
  })
  .superRefine(({ books }, ctx) => {
    for (const key of ['id', 'slug', 'shelfOrder'] as const) {
      const seen = new Set();
      books.forEach((b, i) => {
        if (seen.has(b[key])) ctx.addIssue({ code: 'custom', message: `duplicate ${key}`, path: ['books', i, key] });
        seen.add(b[key]);
      });
    }
  });

/** A content document the site can show: the site title in at least one Site language, so the home screen is never blank. */
export const manifestSchema = storedManifestSchema.refine((m) => Object.keys(m.siteTitle ?? {}).length > 0, {
  message: 'no site title in any Site language: seed the store to fill it',
  path: ['siteTitle'],
});

export type PageImage = z.infer<typeof pageImageSchema>;
export type Crop = z.infer<typeof cropSchema>;
export type Book = z.infer<typeof bookSchema>;
export type BookJson = z.infer<typeof bookJsonSchema>;
export type SiteJson = z.infer<typeof siteJsonSchema>;
export type Manifest = z.infer<typeof manifestSchema>;

/** How many Pages the Preview allows: every Book is a Spread. */
export function previewPageLimit(b: { previewCount: number }): number {
  return 2 * b.previewCount;
}

/** Every public-store key the manifest references. */
export function referencedKeys(m: Manifest): Set<string> {
  const keys = new Set<string>();
  for (const b of m.books)
    for (const img of [b.cover, ...b.pages, b.pastedown, b.backCover])
      for (const v of [...(img?.variants ?? []), ...(img?.thumbs ?? [])])
        for (const p of [v.avif, v.webp]) keys.add(p.slice(1));
  return keys;
}

/**
 * Owner text in the Site language, else en, else the Book language, else any language that has it
 * (docs/plan.md "Languages"); text not tied to a Book, such as the site title, has no Book language and
 * falls back to ru, then be. `lang` is the language actually shown, for the element's `lang` attribute.
 */
export function localize(text: z.infer<typeof l10n>, locale: string, bookLanguage?: (typeof BOOK_LANGUAGES)[number]) {
  const lang = [locale, 'en', bookLanguage, ...LOCALES].find(
    (l): l is (typeof LOCALES)[number] => !!text[l as keyof typeof text],
  );
  return lang && { lang, text: text[lang]! };
}

/** `localize` for an element inside a page in Site language `locale`: `lang` only when the fallback shows another language. */
export function localizeElement(
  text: z.infer<typeof l10n>,
  locale: string,
  bookLanguage?: (typeof BOOK_LANGUAGES)[number],
) {
  const shown = localize(text, locale, bookLanguage);
  return shown && { text: shown.text, lang: shown.lang === locale ? undefined : shown.lang };
}
