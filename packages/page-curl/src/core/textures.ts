// The Pages' pictures and their textures: which copy of a picture to load, when to swap in a larger one, and what a Page
// shows until its own is in.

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
import { drawStrips, raster, type Area, type Fade } from './raster-worker';
import { long, pickForDevice, type ImageVariant, type PageSource } from './pick';

async function loadImage(
  url: string,
  priority: 'high' | 'low' | 'auto' = 'auto',
  again = false,
): Promise<HTMLImageElement> {
  const kept = await keptPicture(url);
  if (kept) return kept;
  // the HTTP cache may keep a "not found" for as long as it would the file (#453): ask past it, and read the answer to
  // its end, or it is not kept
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

/** Where a Page's picture lies on its texture, all in shares of it, and the strips over it: a Page that fills the screen (crop.ts). */
export type Placing = { r: Area; strips?: Fade[] };
/** A texture's px, whether its image fills it, and the px it has per CSS px. */
export type TextureSize = [w: number, h: number, fill: boolean, dpr: number];

type LoadOptions = {
  /** The Pages `load` waits for: all, unless told. */
  first?: (i: number) => boolean;
  /** Runs as each of the others comes in, or fails. */
  onLate?: (i: number) => void;
  /** Loaded only once all others are in. */
  last?: (i: number) => boolean;
  /** A tiny copy of each Page, shown while its picture is not in. */
  blurs?: string[];
};

type UpgradeOptions = {
  /** The long side, CSS px, each Page is shown at. */
  longCss: (i: number) => number;
  /** The size of each Page's texture. */
  size: (i: number) => TextureSize;
  /** Resolves in a frame in which nothing moves; false when the viewer closed. */
  still: () => Promise<boolean>;
  /** The Pages looked at: all, unless told. */
  which?: (i: number) => boolean;
  /** Also those whose picture failed. */
  retry?: boolean;
};

const keyOf = (w: number, h: number) => `${w}x${h}`;

/**
 * Where a Page's `iw`×`ih` image goes on its `w`×`h` px texture: fitted inside on white ("contain"), stretched when it
 * has the Page's shape (`fillsPage`), or filling it (`fill`, the Cover's "cover"); its inner edges on whole CSS px, where the
 * browser puts an <img> drawn by object-fit: the Switch's static face (#187).
 */
export function place(iw: number, ih: number, w: number, h: number, fill: boolean, dpr: number): Area {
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

/** In `chosen`, a Page whose picture failed to load: until `upgrade` is told to ask for it again. */
const FAILED: ImageVariant = { w: -1, h: -1, url: '' };
/** The long side of a blur's texture, px: it has no more to show, and it is made on the main thread. */
const BLUR_PX = 256;

const drop = (tex: Texture) => {
  tex.dispose();
  if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap) tex.image.close();
};

/**
 * Each Page's texture is as large as the Page in device px, so at rest one texel is one pixel (sharp); mipmaps and
 * anisotropy serve the curved part. Where the picture lies on it: `place`.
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
  /** The images, once the first ones are in; 0 before. */
  count = 0;

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
  }

  /** Where Page `i`'s `iw`×`ih` picture goes on its `w`×`h` px texture, and the strips over it. */
  private at(i: number, iw: number, ih: number, [w, h, fill, dpr]: TextureSize): Placing {
    const own = this.placing?.(i);
    if (!own) return { r: place(iw, ih, w, h, fill, dpr) };
    const px = ([x, y, rw, rh]: Area): Area => [x * w, y * h, rw * w, rh * h];
    const strips = own.strips?.map(({ r, line: [x0, y0, x1, y1], stops }) => ({
      r: px(r),
      line: [x0 * w, y0 * h, x1 * w, y1 * h] as Fade['line'],
      stops,
    }));
    return { r: px(own.r), strips };
  }

  /** Draws Page `i`'s picture `img` in the Worker, where it can. */
  private raster(i: number, img: HTMLImageElement, size: TextureSize): Promise<ImageBitmap | null> {
    const [w, h] = size;
    const { r, strips } = this.at(i, img.naturalWidth || w, img.naturalHeight || h, size);
    return raster(img.src, w, h, r, strips);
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
   * Loads the Pages, each as the copy that is sharp for a Page whose long side is `longCss(i)` CSS px. Resolves once the
   * `first` ones are in; the others load behind them, at low priority. `count` covers them all from then on: a Page not
   * in yet, or failed, shows its blur, or is drawn blank.
   */
  async load(
    pages: PageSource[],
    longCss: (i: number) => number,
    { first = () => true, onLate, last = () => false, blurs = [] }: LoadOptions = {},
  ): Promise<void> {
    this.dispose();
    this.loading = true;
    const sources = (this.sources = pages.map((p) => (typeof p === 'string' ? [{ w: 0, h: 0, url: p }] : p)));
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
    this.count = sources.length;
    for (const i of all) if (!this.imgs[i]) void blur(i); // a Turn may show it before its picture is in
  }

  /**
   * Swaps in a larger copy where a Page grew past the one shown, never a smaller one; the shown one stays until it is in.
   * A texture the Page already has is made anew in the Worker, and takes its place once `still` resolves: drawn on the
   * main thread, or in the middle of a Turn, it would cost frames (#426). Resolves true when a Page changed.
   */
  async upgrade({ longCss, size, still, which = () => true, retry = false }: UpgradeOptions): Promise<boolean> {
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
          const bm = await this.raster(i, img, px);
          if (bm) drawn = { key: keyOf(px[0], px[1]), bm };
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

  /** The last image's index, also while they load. */
  get last(): number {
    return this.sources.length - 1;
  }

  /**
   * Makes Page i's texture for a `w`×`h` px Page in the Worker, so `get` only uploads it. Where there is no Worker, or it
   * fails, `get` draws it itself.
   */
  async prepare(i: number, w: number, h: number, fill = false, dpr = 1): Promise<void> {
    const img = this.imgs[i];
    const key = keyOf(w, h);
    if (!img || w < 1 || h < 1 || this.cache.get(i)?.key === key) return;
    const bm = await this.raster(i, img, [w, h, fill, dpr]);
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

  /** Page i's texture for a `w`×`h` px Page, made now if `prepare` has not; its blur while its picture is not in. */
  get(i: number, w: number, h: number, fill = false, dpr = 1): Texture | null {
    const img = this.imgs[i];
    if (w < 1 || h < 1) return null;
    if (!img) return this.blur(i, w, h, fill);
    const key = keyOf(w, h);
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
    const key = keyOf(w, h);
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
