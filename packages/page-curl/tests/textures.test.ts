import { describe, expect, it, vi } from 'vitest';
import { PageTextures, pickVariant, type ImageVariant } from '../src/core/textures';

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
    const loading = t.load(pages, () => 600, (i) => i < 3, onLate).then(() => (done = true));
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
