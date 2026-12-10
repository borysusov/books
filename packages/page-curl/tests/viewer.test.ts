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
    capabilities = { maxTextureSize: 4096, getMaxAnisotropy: () => (this.queries++, 16) };
    queries = 0;
    resized = 0;
    ratio = 1;
    size = [0, 0];
    setClearColor() {}
    getPixelRatio() {
      return this.ratio;
    }
    setPixelRatio(r: number) {
      this.ratio = r;
      this.resized++;
    }
    getSize(t: { set: (x: number, y: number) => unknown }) {
      return t.set(this.size[0]!, this.size[1]!);
    }
    setSize(w: number, h: number) {
      if (this.lost) throw new Error('drawn on a released WebGL context');
      this.size = [w, h];
      this.resized++;
    }
    initTexture() {}
    clearDepth() {}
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

vi.stubGlobal('window', {
  devicePixelRatio: 1,
  innerWidth: 300,
  innerHeight: 400,
  addEventListener: noop,
  removeEventListener: noop,
});
vi.stubGlobal('document', { createElement: () => ({ style: {}, remove: noop }) });
vi.stubGlobal('getComputedStyle', () => ({ position: 'relative' }));
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
);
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

  it('also makes the GPU query and the screen-sized drawing buffer, so the first layout and texture wait on neither (#254)', () => {
    warmUp();
    const v = new Viewer({ container: container() });
    const r = v['renderer'] as unknown as { queries: number; resized: number };
    expect(r.queries).toBe(1);
    const resized = r.resized;
    v.layout();
    v.layout();
    expect(r.resized).toBe(resized);
  });
});

describe('Viewer.setPages (#254)', () => {
  it('has the first Pages drawn off the main thread, and only then uploads each, one a frame', async () => {
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
    const v = new Viewer({ container: container() });
    v.layout();
    vi.spyOn(v.textures, 'load').mockImplementation(async () => {
      v.textures.urls = ['p0', 'p1', 'p2', 'p3', 'p4'];
    });
    const ready = new Set<number>();
    const prepare = vi.spyOn(v.textures, 'prepare').mockImplementation(async (i) => {
      await new Promise((r) => setTimeout(r, 5));
      ready.add(i);
    });
    const drawnBefore: number[] = [];
    vi.spyOn(v.textures, 'get').mockImplementation((i) => {
      if (!ready.has(i)) drawnBefore.push(i);
      return null;
    });

    await v.setPages(['p0', 'p1', 'p2', 'p3', 'p4']);

    expect(new Set(prepare.mock.calls.map(([i]) => i))).toEqual(new Set([0, 1, 2])); // the Cover and the next Turn's Pages
    expect(drawnBefore).toEqual([]); // `get` would draw a Page not prepared on the main thread
    vi.stubGlobal('requestAnimationFrame', () => 1);
    v.dispose();
  });
});

describe('Viewer: a Turn (#285)', () => {
  it("has the next Turn's Pages drawn off the main thread, and uploads them only once the Turn has settled", async () => {
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
    const v = new Viewer({ container: container() });
    v.layout();
    vi.spyOn(v.textures, 'load').mockImplementation(async () => {
      v.textures.urls = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    });
    const prepare = vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    vi.spyOn(v.textures, 'get').mockImplementation(() => ({}) as never);
    const ctrl = v['ctrl'] as unknown as { animating: boolean };
    const uploads: boolean[] = []; // whether a Turn was moving at each upload
    vi.spyOn(v['renderer'], 'initTexture').mockImplementation(() => void uploads.push(ctrl.animating));
    await v.setPages(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    await vi.waitFor(() => expect(uploads).toHaveLength(6)); // the Opening's, then the same again once it reports
    prepare.mockClear();
    uploads.length = 0;

    v.next(); // a committed Turn reports its Page at once
    expect(prepare.mock.calls.map(([i]) => i)).toEqual([0, 1, 2, 3]); // Page 1 shown: back to 0, on to 2 and 3
    await vi.waitFor(() => expect(uploads).toHaveLength(4), { timeout: 3000 });
    expect(uploads).not.toContain(true);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    v.dispose();
  });
});

describe('Viewer: the TurnController is private (#352)', () => {
  it('cannot be reached from outside the Viewer except through bracket access', () => {
    const v = new Viewer({ container: container() });
    // typecheck fails with "unused @ts-expect-error" while `ctrl` is still public
    // @ts-expect-error `ctrl` is private
    const direct = v.ctrl;
    expect(direct).toBe(v['ctrl']);
    v.dispose();
  });
});

describe('Viewer.setPages: overlapping loads (#354)', () => {
  const PAGES = Array.from({ length: 12 }, (_, i) => `p${i}`);

  /** A Viewer whose `textures.load` waits until the test lets each call finish, in any order. */
  const overlapping = () => {
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
    const onPageChange = vi.fn();
    const v = new Viewer({ container: container(), onPageChange });
    v.layout();
    const finish: (() => void)[] = [];
    vi.spyOn(v.textures, 'load').mockImplementation(
      () =>
        new Promise<void>((r) =>
          finish.push(() => {
            v.textures.urls = [...PAGES];
            r();
          }),
        ),
    );
    vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    vi.spyOn(v.textures, 'get').mockReturnValue(null);
    const index = () => (v['ctrl'] as unknown as { index: number }).index;
    const done = () => {
      vi.stubGlobal('requestAnimationFrame', () => 1);
      v.dispose();
    };
    return { v, onPageChange, finish, index, done };
  };

  it('opens where the last goTo said when it comes after the first of two overlapping loads finishes', async () => {
    const { v, onPageChange, finish, index, done } = overlapping();
    const first = v.setPages(PAGES, 1);
    const latest = v.setPages(PAGES, 1); // e.g. an aspect change while the Pages load
    finish[0]!();
    await first;

    v.goTo(4); // the latest load still runs: this decides where the Book opens
    finish[1]!();
    await latest;

    expect(index()).toBe(4);
    expect(onPageChange).toHaveBeenLastCalledWith(4);
    done();
  });

  it('an earlier load finishing first applies no open position, Page change or end of the opening', async () => {
    const { v, onPageChange, finish, index, done } = overlapping();
    const first = v.setPages(PAGES, 2);
    const latest = v.setPages(PAGES, 3);
    finish[0]!();
    await first;

    expect(onPageChange).not.toHaveBeenCalled();
    expect(index()).toBe(0);
    expect(v['opening']).toBe(true);

    finish[1]!();
    await latest;
    expect(onPageChange.mock.calls).toEqual([[3]]);
    expect(index()).toBe(3);
    expect(v['opening']).toBe(false);
    done();
  });

  it('an earlier load finishing after the latest one leaves where the Book is alone', async () => {
    const { v, onPageChange, finish, index, done } = overlapping();
    const first = v.setPages(PAGES, 2);
    const latest = v.setPages(PAGES, 3);
    finish[1]!();
    await latest;
    expect(index()).toBe(3);

    v.goTo(5); // the Book is open: the Visitor moves on before the earlier load is in
    onPageChange.mockClear();
    finish[0]!();
    await first;

    expect(index()).toBe(5);
    expect(onPageChange).not.toHaveBeenCalled();
    expect(v['opening']).toBe(false);
    done();
  });
});
