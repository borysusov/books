// Which web copy of a Page image to load. No three.js here: a page can pick the same copy as the viewer
// (to prefetch it, or to show it as a static image) without loading the viewer.

/** One web copy of a Page image; `w`/`h` 0 when unknown (a plain URL). */
export type ImageVariant = { w: number; h: number; url: string };
/** A Page image: one URL, or its web copies, smallest first. */
export type PageSource = string | ImageVariant[];

/** A copy's long side, px. */
export const long = (v: ImageVariant) => Math.max(v.w, v.h);

/**
 * The copy to load for a Page (docs/plan.md "Textures"): the smallest whose long side covers
 * `longCss × min(dpr, 2)`, never larger than `maxTexture` (2048 on phones), else the largest that fits.
 */
export function pickVariant(
  variants: ImageVariant[],
  d: { longCss: number; dpr: number; maxTexture: number; phone: boolean },
): ImageVariant {
  const need = d.longCss * Math.min(d.dpr, 2);
  const cap = d.phone ? Math.min(d.maxTexture, 2048) : d.maxTexture;
  const fits = variants.filter((v) => long(v) <= cap);
  const pool = fits.length ? fits : variants.slice(0, 1);
  return pool.find((v) => long(v) >= need) ?? pool.at(-1)!;
}

/**
 * The copy this device loads for a Page whose long side is `longCss` CSS px: the viewer's own choice. Without
 * WebGL at hand, `maxTexture` is unknown; the phone cap still applies.
 */
export function pickForDevice(variants: ImageVariant[], longCss: number, maxTexture = Infinity): ImageVariant {
  // ponytail: "phone" = a screen under 500 px on its short side; a tablet is not capped (its MAX_TEXTURE_SIZE still is)
  const phone = Math.min(screen.width, screen.height) < 500;
  return pickVariant(variants, { longCss, dpr: window.devicePixelRatio || 1, maxTexture, phone });
}
