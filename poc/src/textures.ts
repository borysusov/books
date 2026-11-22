import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type WebGLRenderer } from 'three';

export async function listFiles(dir: 'pages' | 'reference'): Promise<string[]> {
  try {
    const r = await fetch(`/__files?dir=${dir}`);
    return r.ok ? ((await r.json()) as string[]) : [];
  } catch {
    return [];
  }
}

export const isImage = (u: string) => /\.(svg|png|jpe?g|webp|avif|gif)$/i.test(u);
export const isVideo = (u: string) => /\.(mp4|mov|m4v|webm)$/i.test(u);

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  return img;
}

/**
 * Page textures rasterised at the exact device-pixel size of the page, so a page at rest maps one
 * texel to one pixel (sharp), with mipmaps and anisotropy for the curved part. The image is fitted
 * inside the sheet ("contain") on white, as Books shows a fixed-layout page.
 */
export class Faces {
  private imgs: (HTMLImageElement | null)[] = [];
  private cache = new Map<number, { key: string; tex: CanvasTexture }>();
  private renderer: WebGLRenderer;
  urls: string[] = [];

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
  }

  async load(urls: string[]): Promise<void> {
    this.dispose();
    this.urls = urls;
    this.imgs = await Promise.all(urls.map((u) => loadImage(u).catch(() => null)));
  }

  /** width / height of the first page (the book's page shape); 3:4 until loaded */
  get aspect(): number {
    const i = this.imgs.find((x) => x?.naturalWidth);
    return i ? i.naturalWidth / i.naturalHeight : 0.75;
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
