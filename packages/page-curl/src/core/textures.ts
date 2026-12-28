// The Pages' textures: from a picture's web copy to the GPU, and what a Page shows until its own is there.

import { LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Texture, type WebGLRenderer } from 'three';
import { fillsPage } from './frame';
import { pickForDevice, type ImageVariant, type PageSource } from './pick';
import { keepPicture } from './pictures';
import { raster, type Area, type Fade } from './raster-worker';

/** Where a Page's picture lies on its texture, all in shares of it, and the strips over it: a Page that fills the screen (crop.ts). */
export type Placing = { r: Area; strips: Fade[] };

/** How a Page is drawn on its texture. */
export type TextureSpec = {
  /** The texture's px, and how many it has per CSS px. */
  w: number;
  h: number;
  dpr: number;
  /** The picture's long side on the screen, CSS px: it picks the copy. */
  longCss: number;
  /** The picture fills the texture, cropped: a Cover's Board. */
  fill: boolean;
  /** The picture's place, where the host says it. */
  placing?: Placing;
};

/**
 * Where a Page's `iw`×`ih` image goes on its `w`×`h` px texture: fitted inside on white ("contain"), stretched when it
 * has the Page's shape (`fillsPage`), or filling it (`fill`, the Cover's "cover"); its inner edges on whole CSS px, where the
 * browser puts an <img> drawn by object-fit: the Switch's static face.
 */
export function place(iw: number, ih: number, w: number, h: number, fill: boolean, dpr: number): Area {
  const s = (fill ? Math.max : Math.min)(w / iw, h / ih);
  const [dw, dh] = !fill && fillsPage(iw / ih, w / h) ? [w, h] : [iw * s, ih * s];
  // an edge at the texture's own stays there: snapped, it could round inside and leave a white strip, at a fractional
  // DPR a line down the spine
  const snap = (v: number, max: number) =>
    Math.abs(v) < 1e-6 ? 0 : Math.abs(v - max) < 1e-6 ? max : Math.round(v / dpr) * dpr;
  const x = snap((w - dw) / 2, w);
  const y = snap((h - dh) / 2, h);
  return [x, y, snap((w + dw) / 2, w) - x, snap((h + dh) / 2, h) - y];
}

/** `picture` drawn as `spec` says. `shape`: the Page's copy, as a blur is only a few px round. */
function draw(picture: Blob, shape: ImageVariant, { w, h, fill, dpr, placing }: TextureSpec): Promise<ImageBitmap> {
  // a plain URL tells no size: its picture has the Page's shape
  if (!placing) return raster(picture, w, h, place(shape.w || w, shape.h || h, w, h, fill, dpr));
  const px = ([x, y, rw, rh]: Area): Area => [x * w, y * h, rw * w, rh * h];
  const strips = placing.strips.map(({ r, line: [x0, y0, x1, y1], stops }) => ({
    r: px(r),
    line: [x0 * w, y0 * h, x1 * w, y1 * h] as Fade['line'],
    stops,
  }));
  return raster(picture, w, h, px(placing.r), strips);
}

/** The long side of a blur's texture, px: it has no more to show. */
const BLUR_PX = 256;
const blurSpec = (spec: TextureSpec): TextureSpec => {
  const k = Math.min(1, BLUR_PX / Math.max(spec.w, spec.h));
  return { ...spec, w: Math.ceil(spec.w * k), h: Math.ceil(spec.h * k), dpr: spec.dpr * k };
};

function textureOf(bitmap: ImageBitmap): Texture<ImageBitmap> {
  const texture = new Texture(bitmap);
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false; // drawn upside down already
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** A Page's texture as `want` asked for it: its `key` is the copy and the size, by which a later one takes its place. */
type Asked = { key: string; copy: ImageVariant; spec: TextureSpec };

/**
 * Each Page's texture is as large as the Page in device px, so at rest one texel is one pixel (sharp); mipmaps and
 * anisotropy serve the curved part. All Pages get theirs once the Book shows, and keep it until another Book opens: a Page
 * seen sharp is never drawn anew. A picture loads, is drawn off the main thread, then waits until the viewer has a frame
 * to hand it to the GPU (`uploadOne`), the Page needed first always going first. Until then the Page shows what it has:
 * the texture of its size before, or its blur.
 */
export class PageTextures {
  private readonly renderer: WebGLRenderer;
  /** Runs when something new can be shown or uploaded. */
  private readonly onDrawn: () => void;
  private sources: ImageVariant[][] = [];
  private blurs: string[] = [];
  /** The Pages that are to have a texture, the one needed first first. */
  private order: number[] = [];
  /** The texture each is to have; none for one whose picture failed. */
  private readonly wanted = new Map<number, string>();
  /** Their pictures are in, and not drawn yet. */
  private readonly loaded = new Map<number, Asked & { picture: Blob }>();
  private drawing = false;
  /** Drawn, and not on the GPU yet. */
  private readonly drawn = new Map<number, { key: string; bitmap: ImageBitmap }>();
  private readonly made = new Map<number, { key: string; texture: Texture }>();
  /** Each Page's blur; null while it is on its way. */
  private readonly blurred = new Map<number, Texture<ImageBitmap> | null>();

  constructor(renderer: WebGLRenderer, onDrawn: () => void) {
    this.renderer = renderer;
    this.onDrawn = onDrawn;
  }

  /** Another Book: its pictures, and a tiny copy of each. Nothing of the one before is left. */
  open(pages: PageSource[], blurs: string[] = []): void {
    this.dispose();
    this.sources = pages.map((page) => (typeof page === 'string' ? [{ w: 0, h: 0, url: page }] : page));
    this.blurs = blurs;
  }

  /** The number of images. */
  get count(): number {
    return this.sources.length;
  }

  private pick(i: number, longCss: number): ImageVariant {
    return pickForDevice(this.sources[i]!, longCss, this.renderer.capabilities.maxTextureSize);
  }

  /**
   * `pages`, the one needed first first, are to have the textures `specOf` says. One that is there, or on its way, is not
   * asked for again; one whose picture failed is.
   */
  want(pages: number[], specOf: (i: number) => TextureSpec): void {
    this.order = pages;
    for (const i of pages) {
      const spec = specOf(i);
      const copy = this.pick(i, spec.longCss);
      const key = `${copy.url} ${spec.w}x${spec.h}`;
      if (this.wanted.get(i) === key) continue;
      this.wanted.set(i, key);
      if (this.made.get(i)?.key === key) continue;
      void this.makeBlur(i, copy, spec);
      void this.load(i, { key, copy, spec });
    }
  }

  private async load(i: number, asked: Asked): Promise<void> {
    const picture = await keepPicture(asked.copy.url, 'high');
    if (this.wanted.get(i) !== asked.key) return;
    if (!picture) return this.fail(i);
    this.loaded.set(i, { ...asked, picture });
    void this.drawNext();
  }

  /** Draws the loaded pictures one at a time, so a Turn meanwhile still says which comes next. */
  private async drawNext(): Promise<void> {
    const i = this.order.find((i) => this.loaded.has(i));
    if (this.drawing || i === undefined) return;
    const { key, copy, spec, picture } = this.loaded.get(i)!;
    this.loaded.delete(i);
    this.drawing = true;
    const bitmap = await draw(picture, copy, spec).catch(() => null);
    this.drawing = false;
    if (this.wanted.get(i) !== key) bitmap?.close();
    else if (!bitmap) this.fail(i);
    else {
      this.drawn.get(i)?.bitmap.close();
      this.drawn.set(i, { key, bitmap });
      this.onDrawn();
    }
    void this.drawNext();
  }

  /** The next `want` tries again. */
  private fail(i: number): void {
    this.wanted.delete(i);
    this.onDrawn();
  }

  private async makeBlur(i: number, copy: ImageVariant, spec: TextureSpec): Promise<void> {
    const { sources } = this;
    const url = this.blurs[i];
    if (!url || this.blurred.has(i)) return;
    this.blurred.set(i, null);
    const picture = await keepPicture(url, 'high');
    const bitmap = picture && (await draw(picture, copy, blurSpec(spec)).catch(() => null));
    if (!bitmap) return;
    if (this.sources !== sources) return bitmap.close();
    this.blurred.set(i, textureOf(bitmap));
    this.onDrawn();
  }

  /** Hands one drawn picture to the GPU, that of the first of `pages` that has one; false when none waits. */
  uploadOne(pages = this.order): boolean {
    const i = pages.find((i) => this.drawn.has(i));
    if (i === undefined) return false;
    const { key, bitmap } = this.drawn.get(i)!;
    this.drawn.delete(i);
    if (this.wanted.get(i) === key) {
      const texture = textureOf(bitmap);
      texture.generateMipmaps = true;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      this.renderer.initTexture(texture);
      this.made.get(i)?.texture.dispose();
      this.made.set(i, { key, texture });
    }
    bitmap.close(); // the GPU has its own: kept, each Page would take its memory twice
    return true;
  }

  /** Page i has the texture it wants, or its picture failed. */
  settled(i: number): boolean {
    const key = this.wanted.get(i);
    return key === undefined || this.made.get(i)?.key === key;
  }

  /** What Page i shows now; null: nothing yet. */
  get(i: number): Texture | null {
    return this.made.get(i)?.texture ?? this.blurred.get(i) ?? null;
  }

  dispose(): void {
    this.sources = [];
    this.order = [];
    this.wanted.clear();
    this.loaded.clear();
    for (const { bitmap } of this.drawn.values()) bitmap.close();
    this.drawn.clear();
    for (const { texture } of this.made.values()) texture.dispose();
    this.made.clear();
    for (const blur of this.blurred.values()) {
      blur?.dispose();
      blur?.image.close();
    }
    this.blurred.clear();
  }
}
