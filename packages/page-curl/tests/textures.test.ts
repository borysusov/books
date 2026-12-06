import { describe, expect, it, vi } from 'vitest';
import { PageTextures, pickVariant, place, type ImageVariant } from '../src/core/textures';

// a 3:4 portrait Page cut at long side 1024 / 2048 / 4096
const copies: ImageVariant[] = [1024, 2048, 4096].map((h) => ({ w: (h * 3) / 4, h, url: `p-${h}.webp` }));
const desktop = { maxTexture: 16384, phone: false };
const pick = (longCss: number, dpr: number, device = desktop, variants = copies) =>
  pickVariant(variants, { longCss, dpr, ...device }).url;

describe('pickVariant (docs/plan.md "Textures")', () => {
  it('takes the smallest copy that covers the long side × DPR', () => {
    expect(pick(600, 1)).toBe('p-1024.webp');
    expect(pick(1024, 1)).toBe('p-1024.webp');
    expect(pick(1025, 1)).toBe('p-2048.webp');
    expect(pick(600, 2)).toBe('p-2048.webp');
    expect(pick(1100, 2)).toBe('p-4096.webp');
  });

  it('counts DPR above 2 as 2', () => {
    expect(pick(600, 3)).toBe('p-2048.webp');
    expect(pick(1000, 3)).toBe('p-2048.webp');
  });

  it('takes the largest copy when none is big enough', () => {
    expect(pick(3000, 2)).toBe('p-4096.webp');
    expect(pick(3000, 2, desktop, copies.slice(0, 2))).toBe('p-2048.webp');
  });

  it('never goes past MAX_TEXTURE_SIZE, unless even the smallest copy does', () => {
    expect(pick(1100, 2, { maxTexture: 4095, phone: false })).toBe('p-2048.webp');
    expect(pick(600, 2, { maxTexture: 2048, phone: false })).toBe('p-2048.webp');
    expect(pick(900, 2, { maxTexture: 1024, phone: false })).toBe('p-1024.webp');
    expect(pick(900, 2, { maxTexture: 512, phone: false })).toBe('p-1024.webp');
  });

  it('caps phones at 2048', () => {
    expect(pick(1100, 2, { maxTexture: 16384, phone: true })).toBe('p-2048.webp');
  });

  it('measures the long side of a landscape copy', () => {
    const wide: ImageVariant[] = [1024, 2048].map((w) => ({ w, h: (w * 3) / 4, url: `w-${w}.webp` }));
    expect(pick(900, 1, desktop, wide)).toBe('w-1024.webp');
    expect(pick(1100, 1, desktop, wide)).toBe('w-2048.webp');
  });

  it('takes a lone copy of unknown size (a plain URL) as it is', () => {
    expect(pick(3000, 2, desktop, [{ w: 0, h: 0, url: 'p.svg' }])).toBe('p.svg');
  });
});

describe('place (#279)', () => {
  it('draws a Page that fills its texture up to every edge, at any DPR: no white strip at the spine', () => {
    for (const dpr of [1, 1.25, 1.5, 2])
      for (let w = 500; w < 510; w++)
        expect(place(3 * 1000, 4 * 1000, w, (w * 4) / 3, false, dpr)).toEqual([0, 0, w, (w * 4) / 3]);
  });

  it('puts the inner edges of a fitted Page on whole CSS px, as object-fit does (#187)', () => {
    // a square image on a 3:4 texture at DPR 1.25: white above and below, the image's edges on whole CSS px
    const [x, y, w, h] = place(100, 100, 600, 800, false, 1.25);
    expect([x, w]).toEqual([0, 600]);
    expect((y / 1.25) % 1).toBe(0);
    expect(((y + h) / 1.25) % 1).toBe(0);
  });

  it("lets the Cover's image overflow its texture as CSS cover does", () => {
    const [x, , w] = place(200, 100, 600, 800, true, 1.25);
    expect(x).toBeLessThan(0);
    expect(x + w).toBeGreaterThan(600);
  });
});

describe('PageTextures.load (#241)', () => {
  it('resolves once the first Pages are in, and takes the others as they come', async () => {
    const decodes = new Map<string, () => void>();
    const requested: { src: string; fetchPriority: string }[] = [];
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        naturalWidth = 300;
        naturalHeight = 400;
        fetchPriority = 'auto';
        decode() {
          requested.push(this);
          return new Promise<void>((r) => decodes.set(this.src, r));
        }
      },
    );
    vi.stubGlobal('screen', { width: 1280, height: 800 });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const t = new PageTextures({ capabilities: { maxTextureSize: 4096 } } as never);
    const onLate = vi.fn();
    let done = false;
    const pages = ['p0.webp', 'p1.webp', 'p2.webp', 'p3.webp', 'p4.webp'];
    const loading = t
      .load(
        pages,
        () => 600,
        (i) => i < 3,
        onLate,
      )
      .then(() => (done = true));
    await Promise.resolve();
    expect(requested.map((r) => r.fetchPriority)).toEqual(['high', 'high', 'high', 'low', 'low']);

    for (const p of pages.slice(0, 3)) decodes.get(p)!();
    await loading;
    expect(done).toBe(true);
    expect(t.count).toBe(5); // the Book has all its Pages, the last two blank until they are in
    expect(onLate).not.toHaveBeenCalled();

    decodes.get('p4.webp')!();
    await vi.waitFor(() => expect(onLate).toHaveBeenCalledTimes(1));
    vi.unstubAllGlobals();
  });
});

describe('PageTextures.prepare (#254)', () => {
  it('draws a Page in a Worker, so `get` only uploads it; where the Worker fails, `get` draws it itself', async () => {
    let fail = false;
    const posted: { url: string; w: number; h: number; r: number[] }[] = [];
    class FakeBitmap {
      closed = false;
      close() {
        this.closed = true;
      }
    }
    vi.stubGlobal('ImageBitmap', FakeBitmap);
    vi.stubGlobal('OffscreenCanvas', class {});
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:raster' }));
    vi.stubGlobal(
      'Worker',
      class {
        private on?: (e: { data: unknown }) => void;
        addEventListener(type: string, f: (e: { data: unknown }) => void) {
          if (type === 'message') this.on = f;
        }
        postMessage(m: { id: number; url: string; w: number; h: number; r: number[] }) {
          posted.push(m);
          setTimeout(() => this.on?.({ data: fail ? { id: m.id } : { id: m.id, bm: new FakeBitmap() } }));
        }
      },
    );
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        naturalWidth = 300;
        naturalHeight = 400;
        decode = () => Promise.resolve();
      },
    );
    const canvases: unknown[] = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const c = { width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {} }) };
        canvases.push(c);
        return c;
      },
    });
    vi.stubGlobal('screen', { width: 1280, height: 800 });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    const t = new PageTextures({ capabilities: { maxTextureSize: 4096, getMaxAnisotropy: () => 1 } } as never);
    await t.load(['https://books.test/p0.webp', 'https://books.test/p1.webp'], () => 600);

    await t.prepare(0, 450, 600, true);
    expect(posted).toEqual([
      { id: expect.any(Number), url: 'https://books.test/p0.webp', w: 450, h: 600, r: [0, 0, 450, 600] },
    ]);
    const tex = t.get(0, 450, 600, true)!;
    expect(tex.image).toBeInstanceOf(FakeBitmap);
    expect(tex.flipY).toBe(false); // the Worker drew it upside down
    expect(canvases).toEqual([]); // nothing drawn on the main thread

    fail = true;
    await t.prepare(1, 450, 600);
    expect(t.get(1, 450, 600)).not.toBeNull();
    expect(canvases).toHaveLength(1);

    t.dispose();
    expect((tex.image as FakeBitmap).closed).toBe(true);
    vi.unstubAllGlobals();
  });
});
