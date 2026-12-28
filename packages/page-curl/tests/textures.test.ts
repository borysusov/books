import { describe, expect, it, vi } from 'vitest';
import { pickVariant, type ImageVariant } from '../src/core/pick';
import { PageTextures, place } from '../src/core/textures';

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

describe('PageTextures: a picture that fails to load (#450)', () => {
  const up = new Set<string>(); // the pictures that load; every other one fails
  const asked: string[] = [];
  const drawn: unknown[] = [];
  const small: ImageVariant[] = [{ w: 300, h: 400, url: 'p1.webp' }];
  const pages = [[{ w: 300, h: 400, url: 'p0.webp' }], small, [{ w: 300, h: 400, url: 'p2.webp' }]];
  const blurs = ['data:b0', 'data:b1', 'data:b2'];
  const still = () => Promise.resolve(true);

  const make = () => {
    up.clear();
    asked.length = drawn.length = 0;
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        naturalWidth = 300;
        naturalHeight = 400;
        decode() {
          asked.push(this.src);
          if (this.src.startsWith('data:')) this.naturalWidth = this.naturalHeight = 16;
          return this.src.startsWith('data:') || up.has(this.src)
            ? Promise.resolve()
            : Promise.reject(new Error('404'));
        }
      },
    );
    vi.stubGlobal('Worker', undefined);
    vi.stubGlobal('document', {
      createElement: () => {
        const drawImage = (img: { src: string }, ...at: number[]) => drawn.push([img.src, ...at.map(Math.round)]);
        const c = { width: 0, height: 0, getContext: () => ({ fillRect() {}, scale() {}, drawImage }) };
        return c;
      },
    });
    vi.stubGlobal('screen', { width: 1280, height: 800 });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    return new PageTextures({ capabilities: { maxTextureSize: 4096, getMaxAnisotropy: () => 1 } } as never);
  };
  const again = (t: PageTextures) =>
    t.upgrade(
      () => 400,
      () => [300, 400, false, 1],
      still,
      undefined,
      true,
    );

  it('shows its blur, over the whole Page, and says one is missing', async () => {
    const t = make();
    up.add('p0.webp').add('p2.webp');
    await t.load(pages, () => 400, undefined, undefined, undefined, blurs);
    expect(t.count).toBe(3);
    expect(t.failed).toEqual([1]);
    expect(t.get(1, 300, 400)).not.toBeNull();
    expect(drawn).toEqual([['data:b1', 0, 0, 300, 400]]); // as the Page lies, not as the square blur would
    expect(t.has(1)).toBe(true); // nothing waits for it
    expect(t.aspect).toBe(0.75);
  });

  it('is asked for again until it is in, and takes the blur’s place', async () => {
    const t = make();
    up.add('p0.webp').add('p2.webp');
    await t.load(pages, () => 400, undefined, undefined, undefined, blurs);
    const blur = t.get(1, 300, 400);
    expect(await again(t)).toBe(false);
    expect(t.failed).toEqual([1]);
    expect(t.get(1, 300, 400)).toBe(blur);

    up.add('p1.webp');
    expect(await again(t)).toBe(true);
    expect(t.failed).toEqual([]);
    expect(t.get(1, 300, 400)).not.toBe(blur);
    expect(drawn.at(-1)).toEqual(['p1.webp', 0, 0, 300, 400]);
    expect(asked.filter((u) => u === 'p1.webp')).toHaveLength(3);
    await again(t); // nothing left to ask for
    expect(asked.filter((u) => u === 'p1.webp')).toHaveLength(3);
  });

  it('is asked for again past the browser’s memory, which may keep a "not found" for a year (#453)', async () => {
    const t = make();
    const get = vi.fn(async () => new Response());
    vi.stubGlobal('fetch', get);
    up.add('p0.webp').add('p2.webp');
    await t.load(pages, () => 400, undefined, undefined, undefined, blurs);
    expect(get).not.toHaveBeenCalled();
    await again(t);
    expect(get.mock.calls).toEqual([['p1.webp', { cache: 'reload' }]]);
  });

  it('a plain URL is asked for again too, and without a blur the Page stays blank until then', async () => {
    const t = make();
    up.add('a.svg');
    await t.load(['a.svg', 'b.svg'], () => 400);
    expect(t.failed).toEqual([1]);
    expect(t.get(1, 300, 400)).toBeNull();
    up.add('b.svg');
    expect(await again(t)).toBe(true);
    expect(t.get(1, 300, 400)).not.toBeNull();
  });

  it('a Page still on its way shows its blur too', async () => {
    const t = make();
    up.add('p0.webp').add('p1.webp').add('p2.webp');
    const Img = Image;
    let arrive!: () => void;
    vi.stubGlobal(
      'Image',
      class extends (Img as unknown as new () => { src: string; decode(): Promise<void> }) {
        override decode() {
          return this.src === 'p2.webp' ? new Promise<void>((r) => (arrive = r)) : super.decode();
        }
      },
    );
    await t.load(
      pages,
      () => 400,
      (i) => i < 2,
      undefined,
      undefined,
      blurs,
    );
    await vi.waitFor(() => expect(t.get(2, 300, 400)).not.toBeNull());
    expect(t.failed).toEqual([]); // it has not failed
    expect(drawn).toEqual([['data:b2', 0, 0, 300, 400]]);
    arrive();
    await vi.waitFor(() => {
      t.get(2, 300, 400);
      expect(drawn.at(-1)).toEqual(['p2.webp', 0, 0, 300, 400]);
    });
  });

  it('is not asked for by a layout, and a Turn to it does not wait while it is asked for again', async () => {
    const t = make();
    up.add('p0.webp').add('p2.webp');
    await t.load(pages, () => 400, undefined, undefined, undefined, blurs);
    const before = asked.length;
    await t.upgrade(
      () => 400,
      () => [300, 400, false, 1],
      still,
    );
    expect(asked).toHaveLength(before);
    const trying = again(t);
    expect(t.failed).toEqual([]);
    expect(t.has(1)).toBe(true);
    await trying;
    expect(t.failed).toEqual([1]);
  });

  it('a larger copy that took over from the first one while that loaded, and failed, counts as failed too', async () => {
    const t = make();
    const two = [
      { w: 300, h: 400, url: 'a-400.webp' },
      { w: 600, h: 800, url: 'a-800.webp' },
    ];
    up.add('p0.webp').add('a-400.webp');
    const Img = Image;
    let arrive!: () => void;
    vi.stubGlobal(
      'Image',
      class extends (Img as unknown as new () => { src: string; decode(): Promise<void> }) {
        override decode() {
          return this.src === 'a-400.webp' ? new Promise<void>((r) => (arrive = r)) : super.decode();
        }
      },
    );
    await t.load(
      [pages[0]!, two],
      () => 400,
      (i) => i < 1,
      undefined,
      undefined,
      blurs,
    );
    await t.upgrade(
      () => 800,
      () => [600, 800, false, 1],
      still,
    ); // the screen turned meanwhile
    arrive();
    await Promise.resolve();
    expect(t.failed).toEqual([1]);
    up.add('a-800.webp');
    expect(
      await t.upgrade(
        () => 800,
        () => [600, 800, false, 1],
        still,
        undefined,
        true,
      ),
    ).toBe(true);
    expect(t.failed).toEqual([]);
  });
});
