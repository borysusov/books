import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type WebGLRenderer } from 'three';
import { fillsPage } from './frame';
import { long, pickForDevice, type ImageVariant, type PageSource } from './pick';

async function loadImage(url: string, priority: 'high' | 'low' | 'auto' = 'auto'): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'async';
  img.fetchPriority = priority;
  img.src = url;
  await img.decode();
  return img;
}

export { pickVariant, type ImageVariant, type PageSource } from './pick';

/**
 * Page textures rasterised at the exact device-pixel size of the page, so a page at rest maps one
 * texel to one pixel (sharp), with mipmaps and anisotropy for the curved part. A Page's image is fitted
 * inside the sheet ("contain") on white, as Books shows a fixed-layout page, or fills it when it has the Page's
 * shape (`fillsPage`); the Cover's fills its Board ("cover").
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
    return pickForDevice(variants, longCss, this.renderer.capabilities.maxTextureSize);
  }

  /**
   * Load the Pages, each as the copy that is sharp for a Page whose long side is `longCss()` CSS px. Resolves once
   * the Pages `first` picks are in (those the viewer opens at and its next Turn shows, #241); the others load
   * behind them, at low priority, and `onLate` runs as each one comes in. `count` covers them all from then on:
   * a Page not in yet has no texture, and the viewer draws it blank until it is.
   */
  async load(pages: PageSource[], longCss: () => number, first: (i: number) => boolean = () => true, onLate?: () => void): Promise<void> {
    this.dispose();
    this.loading = true;
    const sources = (this.sources = pages.map((p) => (typeof p === 'string' ? [{ w: 0, h: 0, url: p }] : p)));
    const need = longCss(); // after `sources`: the Page shape comes from them until the images are in
    this.chosen = this.sources.map((v) => this.pick(v, need));
    this.imgs = this.chosen.map(() => null);
    let late = false;
    const loads = this.chosen.map((v, i) =>
      loadImage(v.url, first(i) ? 'high' : 'low')
        .catch(() => null)
        .then((img) => {
          // a later load, or an upgrade to a larger copy, took over
          if (this.sources !== sources || this.chosen[i] !== v) return;
          this.imgs[i] = img;
          if (late) onLate?.();
        }),
    );
    await Promise.all(loads.filter((_, i) => first(i)));
    if (this.sources !== sources) return;
    late = true;
    this.loading = false;
    this.urls = this.chosen.map((v) => v.url); // only now: `count` is the number of Pages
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

  /**
   * width / height of the book's page shape: the first Page after the Cover, as the Cover may be a little larger;
   * from its copy's size until loaded, else any loaded page, else 3:4
   */
  get aspect(): number {
    const k = this.sources.length > 1 ? 1 : 0;
    const v = this.sources[k]?.[0]; // its smallest copy: every copy has the same shape
    const i = this.imgs[k]?.naturalWidth ? this.imgs[k] : v?.w ? null : this.imgs.find((x) => x?.naturalWidth);
    return i ? i.naturalWidth / i.naturalHeight : v?.w ? v.w / v.h : 0.75;
  }

  get count(): number {
    return this.urls.length;
  }

  get(i: number, w: number, h: number, fill = false, dpr = 1): CanvasTexture | null {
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
    const s = (fill ? Math.max : Math.min)(w / iw, h / ih);
    const [dw, dh] = !fill && fillsPage(iw / ih, w / h) ? [w, h] : [iw * s, ih * s];
    // on whole CSS px, where the browser puts an <img> drawn by object-fit: the Switch's static face (#187)
    const snap = (v: number) => Math.round(v / dpr) * dpr;
    const x = snap((w - dw) / 2);
    const y = snap((h - dh) / 2);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x, y, snap((w + dw) / 2) - x, snap((h + dh) / 2) - y);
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
