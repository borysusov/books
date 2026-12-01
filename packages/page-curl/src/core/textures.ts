import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type WebGLRenderer } from 'three';

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

/** One web copy of a Page image; `w`/`h` 0 when unknown (a plain URL). */
export type ImageVariant = { w: number; h: number; url: string };
/** A Page image: one URL, or its web copies, smallest first. */
export type PageSource = string | ImageVariant[];

const long = (v: ImageVariant) => Math.max(v.w, v.h);

/**
 * The copy to load for a Page (docs/plan.md "Textures"): the smallest whose long side covers
 * `longCss × min(dpr, 2)`, never larger than `maxTexture` (2048 on phones), else the largest that fits.
 */
export function pickVariant(variants: ImageVariant[], d: { longCss: number; dpr: number; maxTexture: number; phone: boolean }): ImageVariant {
  const need = d.longCss * Math.min(d.dpr, 2);
  const cap = d.phone ? Math.min(d.maxTexture, 2048) : d.maxTexture;
  const fits = variants.filter((v) => long(v) <= cap);
  const pool = fits.length ? fits : variants.slice(0, 1);
  return pool.find((v) => long(v) >= need) ?? pool.at(-1)!;
}

/**
 * Page textures rasterised at the exact device-pixel size of the page, so a page at rest maps one
 * texel to one pixel (sharp), with mipmaps and anisotropy for the curved part. The image is fitted
 * inside the sheet ("contain") on white, as Books shows a fixed-layout page.
 */
export class PageTextures {
  private imgs: (HTMLImageElement | null)[] = [];
  private cache = new Map<number, { key: string; tex: CanvasTexture }>();
  private renderer: WebGLRenderer;
  private sources: ImageVariant[][] = [];
  /** The copy each Page shows, or is loading. */
  private chosen: ImageVariant[] = [];
  private loading = false;
  urls: string[] = [];

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
  }

  private pick(variants: ImageVariant[], longCss: number): ImageVariant {
    // ponytail: "phone" = a screen under 500 px on its short side; a tablet is not capped (its MAX_TEXTURE_SIZE still is)
    const phone = Math.min(screen.width, screen.height) < 500;
    return pickVariant(variants, { longCss, dpr: window.devicePixelRatio || 1, maxTexture: this.renderer.capabilities.maxTextureSize, phone });
  }

  /** Load the Pages, each as the copy that is sharp for a Page whose long side is `longCss()` CSS px. */
  async load(pages: PageSource[], longCss: () => number): Promise<void> {
    this.dispose();
    this.loading = true;
    this.sources = pages.map((p) => (typeof p === 'string' ? [{ w: 0, h: 0, url: p }] : p));
    const need = longCss(); // after `sources`: the Page shape comes from them until the images are in
    this.chosen = this.sources.map((v) => this.pick(v, need));
    this.imgs = await Promise.all(this.chosen.map((v) => loadImage(v.url).catch(() => null)));
    this.loading = false;
    this.urls = this.chosen.map((v) => v.url); // only now: `count` is the number of loaded pages
  }

  /**
   * Swap in a larger copy where the Page grew past the one shown, keeping the shown one until it is in;
   * never a smaller one. Resolves true when a Page changed.
   */
  async upgrade(longCss: number): Promise<boolean> {
    if (this.loading) return false; // the viewer lays out, and so upgrades, again once `load` is done
    const ups = this.sources.flatMap((v, i) => {
      const c = this.pick(v, longCss);
      return long(c) > long(this.chosen[i]!) ? [{ i, c, was: this.chosen[i]! }] : [];
    });
    for (const { i, c } of ups) this.chosen[i] = c;
    const done = await Promise.all(
      ups.map(async ({ i, c, was }) => {
        const img = await loadImage(c.url).catch(() => null);
        if (this.chosen[i] !== c) return false; // a later load or upgrade took over
        if (!img) {
          this.chosen[i] = was; // the next layout tries again
          return false;
        }
        this.imgs[i] = img;
        this.cache.get(i)?.tex.dispose();
        this.cache.delete(i);
        return true;
      }),
    );
    return done.includes(true);
  }

  /** width / height of the first page (the book's page shape); from its copy's size, or 3:4, until loaded */
  get aspect(): number {
    const i = this.imgs.find((x) => x?.naturalWidth);
    const v = this.sources[0]?.[0]; // the Cover's smallest copy: every copy has the same shape
    return i ? i.naturalWidth / i.naturalHeight : v?.w ? v.w / v.h : 0.75;
  }

  get count(): number {
    return this.urls.length;
  }

  get(i: number, w: number, h: number): CanvasTexture | null {
    const img = this.imgs[i];
    if (!img || w < 1 || h < 1) return null;
    const key = `${w}x${h}`;
    const hit = this.cache.get(i);
    if (hit?.key === key) return hit.tex;
    hit?.tex.dispose();
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    const iw = img.naturalWidth || w;
    const ih = img.naturalHeight || h;
    const s = Math.min(w / iw, h / ih);
    const dw = iw * s;
    const dh = ih * s;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.magFilter = LinearFilter;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.cache.set(i, { key, tex });
    return tex;
  }

  dispose(): void {
    for (const { tex } of this.cache.values()) tex.dispose();
    this.cache.clear();
  }
}
