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

/** The pictures that come in; every other one fails. */
const there = new Set<string>();
const asked: string[] = [];
const drawn: { url: string; at: number[] }[] = [];
class FakeBitmap {
  closed = false;
  constructor(readonly url: string) {}
  close() {
    this.closed = true;
  }
}
vi.mock('../src/core/raster-worker', () => ({
  raster: async ({ url }: { url: string }, _w: number, _h: number, at: number[]) => {
    drawn.push({ url, at: at.map(Math.round) });
    return new FakeBitmap(url);
  },
}));

describe('PageTextures', () => {
  const spec = (w = 300, h = 400) => ({ w, h, dpr: 1, longCss: h, fill: false });
  let made = 0;
  const make = () => {
    there.clear();
    asked.length = drawn.length = 0;
    vi.stubGlobal('screen', { width: 1280, height: 800 });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url);
      return { ok: url.startsWith('data:') || there.has(url), status: 404, blob: async () => ({ url }) };
    });
    const slug = `t${++made}`; // a picture is kept for good
    const copy = (name: string, h: number) => ({ w: (h * 3) / 4, h, url: `${slug}/${name}-${h}` });
    const pages = ['p0', 'p1'].map((name) => [copy(name, 400), copy(name, 800)]);
    const onDrawn = vi.fn();
    const renderer = { capabilities: { maxTextureSize: 4096, getMaxAnisotropy: () => 1 }, initTexture: vi.fn() };
    const t = new PageTextures(renderer as never, onDrawn);
    const blurs = [`data:${slug}/b0`, `data:${slug}/b1`];
    t.open(pages, blurs);
    const shown = (i: number) => (t.get(i)?.image as FakeBitmap | undefined)?.url;
    const url = (i: number, h: number) => pages[i]!.find((c) => c.h === h)!.url;
    return { t, pages, blurs, onDrawn, shown, url };
  };
  const flush = () => new Promise((done) => setTimeout(done, 5));

  it('a Page shows its blur as its picture would lie, then its picture once that is handed to the GPU', async () => {
    const { t, blurs, onDrawn, shown, url } = make();
    there.add(url(0, 400));
    t.want([0], () => spec());
    t.want([0], () => spec());
    expect([t.settled(0), shown(0)]).toEqual([false, undefined]);
    await flush();
    expect(onDrawn).toHaveBeenCalled();
    expect(shown(0)).toBe(blurs[0]);
    expect(drawn.find((d) => d.url === blurs[0])!.at).toEqual([0, 0, 192, 256]); // not the square it is
    expect([t.uploadOne(), t.uploadOne()]).toEqual([true, false]);
    expect([t.settled(0), shown(0)]).toEqual([true, url(0, 400)]);
    expect(asked.filter((u) => u === url(0, 400))).toHaveLength(1);
  });

  it('a larger Page keeps its texture until the larger copy is there; sizes in between are never drawn', async () => {
    const { t, shown, url } = make();
    there.add(url(0, 400)).add(url(0, 800));
    t.want([0], () => spec());
    await flush();
    t.uploadOne();
    const freed = vi.fn();
    t.get(0)!.addEventListener('dispose', freed);
    drawn.length = 0;
    for (const h of [500, 600, 700, 800]) t.want([0], () => spec((h * 3) / 4, h));
    expect(shown(0)).toBe(url(0, 400));
    await flush();
    t.uploadOne();
    expect(shown(0)).toBe(url(0, 800));
    expect(freed).toHaveBeenCalledOnce();
    expect(drawn).toHaveLength(1);
  });

  it('a picture that failed keeps its blur, and is asked for again when it is next wanted (#450)', async () => {
    const { t, blurs, shown, url } = make();
    t.want([1], () => spec());
    await flush();
    expect([t.settled(1), shown(1), t.uploadOne()]).toEqual([true, blurs[1], false]);
    there.add(url(1, 400));
    t.want([1], () => spec());
    await flush();
    t.uploadOne();
    expect(shown(1)).toBe(url(1, 400));
  });

  it('the Page needed first is drawn and handed over first, also when that changes on the way', async () => {
    const { t, shown, url } = make();
    there.add(url(0, 400)).add(url(1, 400));
    t.want([0, 1], () => spec());
    t.want([1, 0], () => spec());
    await flush();
    expect(drawn.map((d) => d.url).filter((u) => !u.startsWith('data:'))).toHaveLength(2);
    expect(t.uploadOne([])).toBe(false);
    t.uploadOne();
    expect([t.settled(1), t.settled(0)]).toEqual([true, false]);
    t.uploadOne();
    expect([shown(0), shown(1)]).toEqual([url(0, 400), url(1, 400)]);
  });

  it('a picture is let go of once the GPU has it, or another Book is opened; what comes in late is dropped', async () => {
    const { t, url } = make();
    there.add(url(0, 400)).add(url(1, 400));
    t.want([0, 1], () => spec());
    await flush();
    t.uploadOne();
    const first = t.get(0)!;
    expect((first.image as FakeBitmap).closed).toBe(true);
    const freed = vi.fn();
    first.addEventListener('dispose', freed);
    t.open([]);
    expect(freed).toHaveBeenCalledOnce();
    expect([t.uploadOne(), t.count, t.get(0)]).toEqual([false, 0, null]);
  });
});
