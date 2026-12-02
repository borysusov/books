import { afterEach, describe, expect, it, vi } from 'vitest';

// No WebGL in Node: a renderer that throws once its context is released, as the browser's does (#210)
vi.mock('three', async (actual) => ({
  ...(await actual<typeof import('three')>()),
  WebGLRenderer: class {
    lost = false;
    capabilities = { maxTextureSize: 4096 };
    setClearColor() {}
    setPixelRatio() {}
    setSize() {
      if (this.lost) throw new Error('drawn on a released WebGL context');
    }
    render() {
      if (this.lost) throw new Error('drawn on a released WebGL context');
    }
    clear() {}
    dispose() {}
    forceContextLoss() {
      this.lost = true;
    }
  },
}));

const { Viewer } = await import('../src/core/viewer');

const noop = () => {};
const container = () =>
  ({
    style: { setProperty: noop },
    append: noop,
    addEventListener: noop,
    removeEventListener: noop,
    getBoundingClientRect: () => ({ width: 300, height: 400, left: 0, top: 0 }),
  }) as unknown as HTMLElement;

vi.stubGlobal('window', { devicePixelRatio: 1, innerWidth: 300, innerHeight: 400, addEventListener: noop, removeEventListener: noop });
vi.stubGlobal('document', { createElement: () => ({ style: {}, remove: noop }) });
vi.stubGlobal('getComputedStyle', () => ({ position: 'relative' }));
vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
vi.stubGlobal('requestAnimationFrame', () => 1);
vi.stubGlobal('cancelAnimationFrame', noop);

afterEach(() => vi.restoreAllMocks());

describe('Viewer.setPages (#210)', () => {
  it('does nothing once the viewer is closed while its Pages load', async () => {
    const onPageChange = vi.fn();
    const v = new Viewer({ container: container(), onPageChange });
    let loaded!: () => void;
    vi.spyOn(v.textures, 'load').mockReturnValue(new Promise<void>((r) => (loaded = r)));

    const opening = v.setPages(['p0.webp', 'p1.webp']);
    v.dispose(); // Strict Mode's unmount, or a Visitor leaving the Book before it loads
    loaded();

    await expect(opening).resolves.toBeUndefined();
    expect(onPageChange).not.toHaveBeenCalled();
  });
});
