import { afterEach, describe, expect, it, vi } from 'vitest';

// No WebGL in Node: a renderer that throws once its context is released, as the browser's does (#210)
vi.mock('three', async (actual) => ({
  ...(await actual<typeof import('three')>()),
  WebGLRenderer: class {
    static made = 0;
    lost = false;
    domElement = { style: {}, remove: () => {} };
    constructor() {
      (this.constructor as unknown as { made: number }).made++;
    }
    getContext() {
      return { isContextLost: () => this.lost };
    }
    compileAsync() {
      return Promise.resolve();
    }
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

const { Viewer, warmUp } = await import('../src/core/viewer');
const { WebGLRenderer } = (await import('three')) as unknown as { WebGLRenderer: { made: number } };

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

describe('warmUp (#239)', () => {
  it('makes the renderer ahead, and the next viewer takes it instead of making its own', () => {
    warmUp();
    const made = WebGLRenderer.made;
    warmUp(); // the Shelf shown again keeps the one it has
    new Viewer({ container: container() });
    expect(WebGLRenderer.made).toBe(made);
    new Viewer({ container: container() }); // no spare left: a viewer still gets one
    expect(WebGLRenderer.made).toBe(made + 1);
  });
});
