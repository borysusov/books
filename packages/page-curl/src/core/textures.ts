import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  Texture,
  type WebGLRenderer,
} from 'three';
import { fillsPage } from './frame';
import { keptPicture } from './pictures';
import { long, pickForDevice, type ImageVariant, type PageSource } from './pick';

async function loadImage(
  url: string,
  priority: 'high' | 'low' | 'auto' = 'auto',
  again = false,
): Promise<HTMLImageElement> {
  const kept = await keptPicture(url);
  if (kept) return kept;
  // a file missing as a Release goes out is "not found" in the HTTP cache for as long as the file would be kept (#453)
  // read to its end, or it is not kept
  if (again)
    await fetch(url, { cache: 'reload' })
      .then((r) => r.blob())
      .catch(() => {});
  const img = new Image();
  img.decoding = 'async';
  img.fetchPriority = priority;
  img.src = url;
  await img.decode();
  return img;
}

export { pickVariant, type ImageVariant, type PageSource } from './pick';

type Rect = [x: number, y: number, w: number, h: number];
/** One colour over a part of a Page's texture, fading along `line`: its stops as a canvas gradient takes them. */
type Fade = { r: Rect; line: [x0: number, y0: number, x1: number, y1: number]; stops: [number, string][] };
/** Where a Page's picture lies on its texture, all in shares of it, and the strips over it: a Page that fills the screen (crop.ts). */
export type Placing = { r: Rect; strips?: Fade[] };
/** A texture's px, whether its image fills it, and the px it has per CSS px. */
export type TextureSize = [w: number, h: number, fill: boolean, dpr: number];

/**
 * Where a Page's `iw`×`ih` image goes on its `w`×`h` px texture: fitted inside on white ("contain"), stretched when it
 * has the Page's shape (`fillsPage`), or filling it (`fill`, the Cover's "cover"); its inner edges on whole CSS px, where the
 * browser puts an <img> drawn by object-fit: the Switch's static face (#187).
 */
export function place(iw: number, ih: number, w: number, h: number, fill: boolean, dpr: number): Rect {
  const s = (fill ? Math.max : Math.min)(w / iw, h / ih);
  const [dw, dh] = !fill && fillsPage(iw / ih, w / h) ? [w, h] : [iw * s, ih * s];
  // an edge at the texture's own stays there: snapped, it could round inside and leave a white strip, at a fractional
  // DPR a line down the spine (#279)
  const snap = (v: number, max: number) =>
    Math.abs(v) < 1e-6 ? 0 : Math.abs(v - max) < 1e-6 ? max : Math.round(v / dpr) * dpr;
  const x = snap((w - dw) / 2, w);
  const y = snap((h - dh) / 2, h);
  return [x, y, snap((w + dw) / 2, w) - x, snap((h + dh) / 2, h) - y];
}

/** Draws `strips`; the Worker below runs it from its source, so it may use nothing from outside. */
function drawStrips(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, strips: Fade[] = []) {
  for (const { r, line, stops } of strips) {
    const fade = ctx.createLinearGradient(...line);
    for (const [at, colour] of stops) fade.addColorStop(at, colour);
    ctx.fillStyle = fade;
    ctx.fillRect(...r);
  }
}

// A Worker that fetches a Page's copy (from the HTTP cache: it is in already) and draws its texture as `get` does,
// upside down, as WebGL wants it (an ImageBitmap ignores `flipY`). Inline, so no bundler has to find a worker file.
const RASTER = `onmessage = async ({ data: { id, url, w, h, r, strips } }) => {
  try {
    const img = await createImageBitmap(await (await fetch(url)).blob());
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(0, h);
    ctx.scale(1, -1);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, r[0], r[1], r[2], r[3]);
    (${drawStrips})(ctx, strips);
    img.close();
    const bm = c.transferToImageBitmap();
    postMessage({ id, bm }, [bm]);
  } catch {
    postMessage({ id });
  }
};`;
let worker: Worker | null | undefined;
const waiting = new Map<number, (bm: ImageBitmap | null) => void>();
let lastId = 0;
const stop = () => {
  worker = null;
  for (const done of waiting.values()) done(null);
  waiting.clear();
};

/** Page `url` drawn on a `w`×`h` texture at `r`, `strips` over it, made in the Worker; null where there is none, or it failed. */
export function raster(url: string, w: number, h: number, r: Rect, strips?: Fade[]): Promise<ImageBitmap | null> {
  if (worker === undefined) {
    try {
      worker =
        typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined'
          ? null
          : new Worker(URL.createObjectURL(new Blob([RASTER], { type: 'text/javascript' })));
    } catch {
      worker = null; // a Content Security Policy without blob: workers
    }
    worker?.addEventListener('message', ({ data }: MessageEvent<{ id: number; bm?: ImageBitmap }>) => {
      waiting.get(data.id)?.(data.bm ?? null);
      waiting.delete(data.id);
    });
    worker?.addEventListener('error', stop);
  }
  if (!worker) return Promise.resolve(null);
  const id = ++lastId;
  const w0 = worker;
  return new Promise((done) => {
    waiting.set(id, done);
    w0.postMessage({ id, url, w, h, r, strips });
  });
}

/** In `chosen`, a Page whose picture failed to load: until `upgrade` is told to ask for it again. */
const FAILED: ImageVariant = { w: -1, h: -1, url: '' };
/** The long side of a blur's texture, px: it has no more to show, and it is made on the main thread. */
const BLUR_PX = 256;

const drop = (tex: Texture) => {
  tex.dispose();
  if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap) tex.image.close();
};

/**
 * Page textures rasterised at the exact device-pixel size of the page, so a page at rest maps one
 * texel to one pixel (sharp), with mipmaps and anisotropy for the curved part. A Page's image is fitted
 * inside the sheet ("contain") on white, as Books shows a fixed-layout page, or fills it when it has the Page's
 * shape (`fillsPage`); the Cover's fills its Board ("cover").
 */
export class PageTextures {
  private imgs: (HTMLImageElement | null)[] = [];
  private cache = new Map<number, { key: string; tex: Texture }>();
  /** Each Page's blur, and its texture: it stands in while the Page's picture is not in (#450). */
  private blurs: (HTMLImageElement | null)[] = [];
  private blurred = new Map<number, { key: string; tex: Texture }>();
  /** The Pages whose picture failed and has not come in since, also while it is asked for again. */
  private lost = new Set<number>();
  private renderer: WebGLRenderer;
  private sources: ImageVariant[][] = [];
  /** The copy each Page shows, or is loading. */
  private chosen: ImageVariant[] = [];
  private loading = false;
  /** Each Page's place on its texture where the host gives it, and the strips over it. */
  placing: ((i: number) => Placing) | undefined;
  urls: string[] = [];

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
  }

  /** Where Page `i`'s `iw`×`ih` picture goes on its `w`×`h` px texture, and the strips over it. */
  private at(i: number, iw: number, ih: number, [w, h, fill, dpr]: TextureSize): Placing {
    const own = this.placing?.(i);
    if (!own) return { r: place(iw, ih, w, h, fill, dpr) };
    const px = ([x, y, rw, rh]: Rect): Rect => [x * w, y * h, rw * w, rh * h];
    const strips = own.strips?.map(({ r, line: [x0, y0, x1, y1], stops }) => ({
      r: px(r),
      line: [x0 * w, y0 * h, x1 * w, y1 * h] as Fade['line'],
      stops,
    }));
    return { r: px(own.r), strips };
  }

  /** Draws a Page's picture as `at` says on a `w`×`h` canvas. */
  private paint(ctx: CanvasRenderingContext2D, img: HTMLImageElement, { r, strips }: Placing, w: number, h: number) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, ...r);
    drawStrips(ctx, strips);
  }

  private pick(variants: ImageVariant[], longCss: number): ImageVariant {
    return pickForDevice(variants, longCss, this.renderer.capabilities.maxTextureSize);
  }

  /**
   * Load the Pages, each as the copy that is sharp for a Page whose long side is `longCss(i)` CSS px. Resolves once
   * the Pages `first` picks are in (those the viewer opens at and its next Turn shows, #241); the others load
   * behind them, at low priority, and `onLate` runs as each one comes in. `count` covers them all from then on:
   * a Page not in yet shows its blur (`blurs`, one a Page), and without one the viewer draws it blank. So does one whose
   * picture failed, until an `upgrade` gets it (`failed`). `last`: only once all others are in.
   */
  async load(
    pages: PageSource[],
    longCss: (i: number) => number,
    first: (i: number) => boolean = () => true,
    onLate?: (i: number) => void,
    last: (i: number) => boolean = () => false,
    blurs: string[] = [],
  ): Promise<void> {
    this.dispose();
    this.loading = true;
    const sources = (this.sources = pages.map((p) => (typeof p === 'string' ? [{ w: 0, h: 0, url: p }] : p)));
    // after `sources`: the Page shape comes from them until the images are in
    this.chosen = this.sources.map((v, i) => this.pick(v, longCss(i)));
    this.imgs = this.chosen.map(() => null);
    this.blurs = this.chosen.map(() => null);
    this.lost.clear();
    let late = false;
    const blur = async (i: number) => {
      if (this.blurs[i] || !blurs[i]) return;
      const img = await loadImage(blurs[i]).catch(() => null);
      if (this.sources === sources) this.blurs[i] = img;
    };
    const load = async (i: number) => {
      const v = this.chosen[i]!;
      const img = await loadImage(v.url, first(i) ? 'high' : 'low').catch(() => null);
      if (!img) await blur(i);
      // a later load, or an upgrade to a larger copy, took over
      if (this.sources !== sources || this.chosen[i] !== v) return;
      this.imgs[i] = img;
      if (!img) this.fail(i);
      if (late) onLate?.(i);
    };
    const all = [...sources.keys()];
    const waits = (i: number) => last(i) && !first(i);
    const loads = new Map(all.filter((i) => !waits(i)).map((i) => [i, load(i)]));
    void Promise.all(loads.values()).then(() => {
      if (this.sources === sources) for (const i of all.filter(waits)) void load(i);
    });
    await Promise.all(all.filter(first).map((i) => loads.get(i)));
    if (this.sources !== sources) return;
    late = true;
    this.loading = false;
    this.urls = this.chosen.map((v) => v.url); // only now: `count` is the number of Pages
    for (const i of all) if (!this.imgs[i]) void blur(i); // a Turn may show it before its picture is in
  }

  /**
   * Swap in a larger copy where the Page grew past the one shown, keeping the shown one until it is in;
   * never a smaller one; only the Pages `which` picks; those whose picture failed only with `retry`. A texture the Page already has is made anew in the Worker, of the size `size(i)`, and takes its
   * place once `still` resolves: drawn on the main thread, or in the middle of a Turn, it would cost frames (#426).
   * `still` resolves false when the viewer closed. Resolves true when a Page changed.
   */
  async upgrade(
    longCss: (i: number) => number,
    size: (i: number) => TextureSize,
    still: () => Promise<boolean>,
    which: (i: number) => boolean = () => true,
    retry = false,
  ): Promise<boolean> {
    if (this.loading) return false; // the viewer lays out, and so upgrades, again once `load` is done
    const ups = this.sources.flatMap((v, i) => {
      if (!which(i) || (this.chosen[i] === FAILED && !retry)) return [];
      const c = this.pick(v, longCss(i));
      return long(c) > long(this.chosen[i]!) ? [{ i, c, was: this.chosen[i]! }] : [];
    });
    for (const { i, c } of ups) this.chosen[i] = c;
    const done = await Promise.all(
      ups.map(async ({ i, c, was }) => {
        const img = await loadImage(c.url, 'auto', retry).catch(() => null);
        if (this.chosen[i] !== c) return false; // a later load or upgrade took over
        if (!img) {
          // the next call tries again; with none shown (this one took over from its first copy), it has failed too
          if (this.imgs[i]) this.chosen[i] = was;
          else this.fail(i);
          return false;
        }
        let drawn: { key: string; bm: ImageBitmap } | undefined;
        if (this.cache.has(i) || this.blurred.has(i)) {
          const px = size(i);
          const [w, h] = px;
          const { r, strips } = this.at(i, img.naturalWidth || w, img.naturalHeight || h, px);
          const bm = await raster(img.src, w, h, r, strips);
          if (bm) drawn = { key: `${w}x${h}`, bm };
        }
        if (!(await still()) || this.chosen[i] !== c) {
          drawn?.bm.close();
          return false;
        }
        this.imgs[i] = img;
        this.lost.delete(i);
        const hit = this.cache.get(i);
        if (drawn && (!hit || drawn.key === hit.key)) this.put(i, drawn.key, drawn.bm);
        else {
          // no Worker, or the Page changed its size meanwhile: `get` draws it
          drawn?.bm.close();
          if (hit) drop(hit.tex);
          this.cache.delete(i);
        }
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

  /** The last image's index, also while they load. */
  get last(): number {
    return this.sources.length - 1;
  }

  get count(): number {
    return this.urls.length;
  }

  /**
   * Page i's texture for a `w`×`h` px Page, made off the main thread (fetched, decoded and drawn in a Worker), so `get`
   * only uploads it: drawn on the main thread, each costs a host's animation a frame (the Opening's grow, #254).
   * Where there is no Worker or OffscreenCanvas, or it fails, `get` draws it as before.
   */
  async prepare(i: number, w: number, h: number, fill = false, dpr = 1): Promise<void> {
    const img = this.imgs[i];
    const key = `${w}x${h}`;
    if (!img || w < 1 || h < 1 || this.cache.get(i)?.key === key) return;
    const { r, strips } = this.at(i, img.naturalWidth || w, img.naturalHeight || h, [w, h, fill, dpr]);
    const bm = await raster(img.src, w, h, r, strips);
    if (!bm) return;
    // a later load or upgrade took over, or `get` drew it meanwhile
    if (this.imgs[i] !== img || this.cache.get(i)?.key === key) return bm.close();
    this.put(i, key, bm);
  }

  private fail(i: number): void {
    this.chosen[i] = FAILED;
    this.lost.add(i);
  }

  /** The Pages whose picture failed to load: an `upgrade` with `retry` asks for it again. */
  get failed(): number[] {
    return [...this.chosen.keys()].filter((i) => this.chosen[i] === FAILED);
  }

  /** Page i's texture is made, or its picture failed: nothing to wait for. */
  has(i: number): boolean {
    return this.cache.has(i) || this.lost.has(i);
  }

  /** Page i's texture is `bm` from now on, drawn in the Worker. */
  private put(i: number, key: string, bm: ImageBitmap): void {
    const hit = this.cache.get(i);
    if (hit) drop(hit.tex);
    this.unblur(i);
    const tex = this.texture(new Texture(bm));
    tex.flipY = false; // drawn upside down already
    tex.needsUpdate = true;
    this.cache.set(i, { key, tex });
  }

  get(i: number, w: number, h: number, fill = false, dpr = 1): Texture | null {
    const img = this.imgs[i];
    if (w < 1 || h < 1) return null;
    if (!img) return this.blur(i, w, h, fill);
    const key = `${w}x${h}`;
    const hit = this.cache.get(i);
    if (hit?.key === key) return hit.tex;
    if (hit) drop(hit.tex);
    this.unblur(i);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    this.paint(ctx, img, this.at(i, img.naturalWidth || w, img.naturalHeight || h, [w, h, fill, dpr]), w, h);
    const tex = this.texture(new CanvasTexture(canvas));
    this.cache.set(i, { key, tex });
    return tex;
  }

  /** Page i's blur as the Page's picture would lie on a `w`×`h` px Page, on a small texture. */
  private blur(i: number, w: number, h: number, fill: boolean): Texture | null {
    const img = this.blurs[i];
    if (!img) return null;
    const key = `${w}x${h}`;
    const hit = this.blurred.get(i);
    if (hit?.key === key) return hit.tex;
    this.unblur(i);
    const canvas = document.createElement('canvas');
    const k = Math.min(1, BLUR_PX / Math.max(w, h));
    canvas.width = Math.ceil(w * k);
    canvas.height = Math.ceil(h * k);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(canvas.width / w, canvas.height / h);
    // the picture's own shape: a blur's few px round it
    const v = this.sources[i]![0]!;
    this.paint(
      ctx,
      img,
      this.at(i, v.w || img.naturalWidth || w, v.h || img.naturalHeight || h, [w, h, fill, 1]),
      w,
      h,
    );
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = LinearFilter;
    this.blurred.set(i, { key, tex });
    return tex;
  }

  private unblur(i: number): void {
    const hit = this.blurred.get(i);
    if (hit) drop(hit.tex);
    this.blurred.delete(i);
  }

  private texture(tex: Texture): Texture {
    tex.colorSpace = SRGBColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.magFilter = LinearFilter;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  /** Frees every texture but those of the Pages `which` picks. */
  keep(which: (i: number) => boolean): void {
    for (const [i, { tex }] of this.cache) {
      if (which(i)) continue;
      drop(tex);
      this.cache.delete(i);
    }
  }

  dispose(): void {
    for (const { tex } of [...this.cache.values(), ...this.blurred.values()]) drop(tex);
    this.cache.clear();
    this.blurred.clear();
  }
}
