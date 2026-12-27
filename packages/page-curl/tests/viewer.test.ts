import { afterEach, describe, expect, it, vi } from 'vitest';

/** The GPU: `busy` while it still works on what it was sent, so a fence is not signalled (#384). */
const gpu = vi.hoisted(() => ({ busy: false }));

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
      return {
        isContextLost: () => this.lost,
        fenceSync: () => ({}),
        flush: () => {},
        getSyncParameter: () => (gpu.busy ? 'unsignalled' : 'signalled'),
        deleteSync: () => {},
        SIGNALED: 'signalled',
      };
    }
    setScissorTest() {}
    setScissor() {}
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
const { DEFAULTS } = await import('../src/core/config');
const { bookPlaces } = await import('../src/core/frame');
const three = await import('three');
const { Vector3 } = three;
const { WebGLRenderer } = three as unknown as { WebGLRenderer: { made: number } };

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

type Handler = (e: Partial<PointerEvent>) => void;
/** A container for a viewer made after it, and what sends the pointer events the viewer hears there and on the window. */
const touched = (scale = 1) => {
  const [box, win]: Record<string, Handler[]>[] = [{}, {}];
  const into = (to: Record<string, Handler[]>) => (type: string, fn: Handler) => (to[type] ??= []).push(fn);
  const viewport = Object.assign(new EventTarget(), { scale });
  vi.stubGlobal('window', {
    ...window,
    visualViewport: viewport,
    addEventListener: into(win!),
  });
  const el = container();
  el.addEventListener = into(box!) as unknown as typeof el.addEventListener;
  el.setPointerCapture = noop;
  const target = { closest: () => null } as unknown as EventTarget;
  const finger = (e: Partial<PointerEvent>) => ({
    button: 0,
    pointerType: 'touch',
    isPrimary: true,
    pointerId: 1,
    clientY: 200,
    timeStamp: 0,
    buttons: 1,
    target,
    ...e,
  });
  // the window hears an event before the Book does
  const send = (type: string) => (e: Partial<PointerEvent>) =>
    [win!, box!].forEach((h) => h[type]?.forEach((fn) => fn(finger(e))));
  return { el, send };
};
// `touched` puts its own window in place: without this the tests after it run zoomed in, and on a slow machine a viewer is made sharper in the middle of one
const plain = window;
afterEach(() => void vi.stubGlobal('window', plain));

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

describe('a new browser: the shaders are ready before a Book is drawn (#384)', () => {
  const later = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  afterEach(() => void (gpu.busy = false));

  it('warmUp resolves only once the GPU has drawn with them', async () => {
    gpu.busy = true;
    const ready = vi.fn();
    const warm = warmUp().then(ready);
    await later();
    expect(ready).not.toHaveBeenCalled();
    gpu.busy = false;
    await warm;
    expect(ready).toHaveBeenCalledOnce();
    new Viewer({ container: container() }).dispose(); // takes the spare one
  });

  it('a viewer opened before that draws nothing, then opens its Book', async () => {
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
    gpu.busy = true;
    const onPageChange = vi.fn();
    const v = new Viewer({ container: container(), onPageChange });
    vi.spyOn(v.textures, 'load').mockImplementation(async () => {
      v.textures.urls = ['p0', 'p1'];
    });
    vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    vi.spyOn(v.textures, 'get').mockReturnValue(null);
    const drawn = vi.spyOn(v.renderer, 'clearDepth'); // before each Sheet of a drawn frame
    const opening = v.setPages(['p0.webp', 'p1.webp']);
    v.layout();
    await later();
    expect(drawn).not.toHaveBeenCalled();
    expect(onPageChange).not.toHaveBeenCalled();
    gpu.busy = false;
    await opening;
    expect(drawn).toHaveBeenCalled();
    expect(onPageChange).toHaveBeenCalledWith(0);
    vi.stubGlobal('requestAnimationFrame', () => 1);
    v.dispose();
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
  it('a frame that comes meanwhile draws no Page itself and reports none (#425)', async () => {
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
    const onPageChange = vi.fn();
    const v = new Viewer({ container: container(), onPageChange });
    vi.spyOn(v.textures, 'load').mockImplementation(async () => {
      v.textures.urls = ['p0', 'p1', 'p2'];
    });
    let made!: () => void;
    vi.spyOn(v.textures, 'prepare').mockReturnValue(new Promise<void>((r) => (made = r)));
    const get = vi.spyOn(v.textures, 'get').mockReturnValue(null);
    v.layout();
    const opening = v.setPages(['p0', 'p1', 'p2']);
    v.wake(); // as the layout and the params of a new viewer do
    await new Promise((r) => setTimeout(r, 30));
    expect(get).not.toHaveBeenCalled();
    expect(onPageChange).not.toHaveBeenCalled();
    made();
    await opening;
    expect(get).toHaveBeenCalled();
    expect(onPageChange).toHaveBeenCalledOnce();
    v.dispose();
  });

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

describe('Viewer.setParams (#457)', () => {
  it('a setting no longer given goes back to its own value', () => {
    const v = new Viewer({ container: container(), params: { ...DEFAULTS, zeta: 0.9 } });
    const now = () => (v as unknown as { params: typeof DEFAULTS }).params;
    v.setParams({ omega: 1000, jumpZoom: true }, 'spread');
    expect(now()).toMatchObject({ omega: 1000, jumpZoom: true, zeta: 0.9, layout: 'spread' });
    v.setParams(undefined, 'spread');
    expect(now()).toEqual({ ...DEFAULTS, zeta: 0.9, layout: 'spread' });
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

  /** A viewer whose `textures.load` calls each wait until the test lets them finish, in any order. */
  function overlapping() {
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
    const onPageChange = vi.fn();
    const v = new Viewer({ container: container(), onPageChange });
    v.layout();
    const finish: (() => void)[] = [];
    const fail: ((e: Error) => void)[] = [];
    vi.spyOn(v.textures, 'load').mockImplementation(
      () =>
        new Promise<void>((r, no) => {
          fail.push(no);
          finish.push(() => {
            v.textures.urls = [...PAGES];
            r();
          });
        }),
    );
    vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    vi.spyOn(v.textures, 'get').mockImplementation(() => ({}) as never);
    const ctrl = v['ctrl'] as unknown as { index: number };
    const done = () => {
      vi.stubGlobal('requestAnimationFrame', () => 1);
      v.dispose();
    };
    return { v, onPageChange, finish, fail, ctrl, done };
  }

  it('opens where the last goTo said, when the goTo comes after the first of two loads finishes', async () => {
    const { v, onPageChange, finish, ctrl, done } = overlapping();
    const a = v.setPages(PAGES, 1);
    const b = v.setPages(PAGES, 2); // an aspect change while the first load runs
    finish[0]!();
    await a;
    v.goTo(4); // the second load is still running
    finish[1]!();
    await b;

    expect(ctrl.index).toBe(4);
    expect(onPageChange).toHaveBeenLastCalledWith(4);
    done();
  });

  it('an earlier load finishing first leaves the open position, the Page change and the opening alone', async () => {
    const { v, onPageChange, finish, ctrl, done } = overlapping();
    const start = ctrl.index;
    const a = v.setPages(PAGES, 1);
    const b = v.setPages(PAGES, 3);
    finish[0]!();
    await a;

    expect(ctrl.index).toBe(start);
    expect(onPageChange).not.toHaveBeenCalled();
    expect(v['opening']).toBe(true);

    finish[1]!();
    await b;
    expect(ctrl.index).toBe(3);
    expect(onPageChange.mock.calls).toEqual([[3]]);
    expect(v['opening']).toBe(false);
    done();
  });

  it('an earlier load finishing after the latest one changes nothing', async () => {
    const { v, onPageChange, finish, ctrl, done } = overlapping();
    const a = v.setPages(PAGES, 1);
    const b = v.setPages(PAGES, 3);
    finish[1]!();
    await b;
    expect(ctrl.index).toBe(3);
    expect(onPageChange.mock.calls).toEqual([[3]]);
    v.goTo(5); // the Visitor moves on in the opened Book

    finish[0]!();
    await a;
    expect(ctrl.index).toBe(5);
    expect(onPageChange.mock.calls).toEqual([[3], [5]]);
    expect(v['opening']).toBe(false);
    done();
  });

  it('a load that rejects says so and leaves the viewer free: a goTo is applied, and the next setPages opens the Book (#376)', async () => {
    const { v, onPageChange, finish, fail, ctrl, done } = overlapping();
    const a = v.setPages(PAGES, 1);
    finish[0]!();
    await a;

    const error = new Error('no picture');
    const b = v.setPages(PAGES, 2);
    fail[1]!(error);
    await expect(b).rejects.toBe(error);
    expect(v['opening']).toBe(false);
    v.goTo(4);
    expect(ctrl.index).toBe(4);

    const c = v.setPages(PAGES, 3);
    finish[2]!();
    await c;
    expect(ctrl.index).toBe(3);
    expect(onPageChange).toHaveBeenLastCalledWith(3);
    done();
  });

  it('an earlier load that rejects leaves the later one loading, and it opens where the last goTo said (#376)', async () => {
    const { v, finish, fail, ctrl, done } = overlapping();
    const start = ctrl.index;
    const a = v.setPages(PAGES, 1);
    const b = v.setPages(PAGES, 3);
    fail[0]!(new Error('no picture'));
    await expect(a).rejects.toThrow('no picture');
    expect(v['opening']).toBe(true);
    v.goTo(5);
    expect(ctrl.index).toBe(start); // kept for the load that still runs

    finish[1]!();
    await b;
    expect(ctrl.index).toBe(5);
    expect(v['opening']).toBe(false);
    done();
  });

  it('a texture that cannot be made after the load leaves the viewer not opening, and the next setPages opens the Book (#376)', async () => {
    const { v, finish, ctrl, done } = overlapping();
    vi.mocked(v.textures.prepare).mockRejectedValueOnce(new Error('no texture'));
    const a = v.setPages(PAGES, 1);
    finish[0]!();
    await expect(a).rejects.toThrow('no texture');
    expect(v['opening']).toBe(false);

    const b = v.setPages(PAGES, 3);
    finish[1]!();
    await b;
    expect(ctrl.index).toBe(3);
    done();
  });
});

describe('Viewer: a Book with a Back cover (#425)', () => {
  const open = async (index: number, opts: Partial<ConstructorParameters<typeof Viewer>[0]> = {}) => {
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => setTimeout(() => f(performance.now()), 0));
    const v = new Viewer({ container: container(), ...opts });
    v.setAspect(0.75, 0.75, 0.8);
    vi.spyOn(v.textures, 'load').mockImplementation(async (pages) => {
      v.textures.urls = pages.map(String);
    });
    vi.spyOn(v.textures, 'has').mockReturnValue(true);
    const prepare = vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    const get = vi.spyOn(v.textures, 'get').mockReturnValue(null);
    await v.setPages(['p0', 'p1', 'p2', 'p3'], index, 'back');
    return { v, prepare, get };
  };
  const close = (v: InstanceType<typeof Viewer>) => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    v.dispose();
  };

  it('has one more step than its Pages, and closes on the Back cover, which fills its Board', async () => {
    const onPageChange = vi.fn();
    const { v, get } = await open(4, { onPageChange });
    expect(v.sheetCount).toBe(5); // four Pages, one at a time, and the back Board
    v.goTo(5);
    expect(onPageChange).toHaveBeenLastCalledWith(5);
    const [, w, h, fill] = get.mock.calls.findLast(([i]) => i === 4)!;
    expect(fill).toBe(true);
    expect(w / h).toBeCloseTo(0.8, 1);
    close(v);
  });

  it('makes the Back cover ready before the Turn that shows it, not at the Cover', async () => {
    const near = await open(4);
    expect(near.prepare.mock.calls.map(([i]) => i)).toContain(4);
    close(near.v);
    const far = await open(0);
    expect(far.prepare.mock.calls.map(([i]) => i)).not.toContain(4);
    close(far.v);
  });

  it.each([
    ['shows it', 3, 'next', 4],
    ['closes', 4, 'next', 5],
    ['opens from the back', 5, 'prev', 4],
  ] as const)('%s only once the End card is ready, and then by itself (#425)', async (_, index, step, to) => {
    const { v } = await open(index);
    v.setEndReady(false);
    v[step]();
    expect(v['ctrl'].turns).toHaveLength(0);
    expect(v['ctrl'].index).toBe(index);
    v.setEndReady(true);
    await vi.waitFor(() => expect(v['ctrl'].index).toBe(to));
    close(v);
  });

  it('a Turn that waits is dropped for a newer one, and made anyway after 3 s', async () => {
    const { v } = await open(4);
    v.setEndReady(false);
    v.next();
    expect(v['waiting']).toBeDefined();
    v.prev();
    expect(v['ctrl'].index).toBe(3); // an own Page: nothing to wait for
    expect(v['waiting']).toBeUndefined();
    v.goTo(4);
    vi.useFakeTimers();
    v.next();
    vi.advanceTimersByTime(3000);
    vi.useRealTimers();
    expect(v['ctrl'].index).toBe(5);
    close(v);
  });

  /** The closed Back cover, its End card not ready yet, pressed at (150, 200) and moved by (dx, dy). */
  const pressedEarly = async (dx: number, dy: number, end: 'pointerup' | 'pointercancel') => {
    const { el, send } = touched();
    const { v } = await open(5, { container: el, onVerticalDrag: () => {} });
    v.setEndReady(false);
    send('pointerdown')({ clientX: 150 });
    // like a hand's drag, in steps, the first ones small
    for (const k of [0.02, 0.1, 0.5, 1])
      send('pointermove')({ clientX: 150 + k * dx, clientY: 200 + k * dy, timeStamp: 400 + 100 * k });
    send(end)({ clientX: 150 + dx, clientY: 200 + dy, timeStamp: 510 });
    return v;
  };

  it.each([
    ['up or down, drifting sideways (a Switch)', 100, -150, 'pointerup'],
    ['nowhere, let go late', 0, 0, 'pointerup'],
    ['nowhere, and taken over by the browser', 0, 0, 'pointercancel'],
    ['on, away from the Pages', -100, 0, 'pointerup'],
  ] as const)(
    'a press before the End card is ready opens nothing once it is, moved %s (#474)',
    async (_, dx, dy, end) => {
      const v = await pressedEarly(dx, dy, end);
      expect(v['waiting']).toBeUndefined();
      v.setEndReady(true);
      await vi.waitFor(() => expect(v['endReady']).toBe(true)); // when a Turn that waits is made
      expect(v['ctrl'].index).toBe(5);
      close(v);
    },
  );

  it('a drag that opens the Back cover before the End card is ready still opens it once it is (#474)', async () => {
    const v = await pressedEarly(100, 10, 'pointerup');
    v.setEndReady(true);
    await vi.waitFor(() => expect(v['ctrl'].index).toBe(4));
    close(v);
  });

  it('tells the host how the End card lies: flat, turning with the Board, then hidden under it', async () => {
    const onEndMove = vi.fn();
    const { v } = await open(4, { onEndMove });
    expect(onEndMove).not.toHaveBeenCalled(); // flat, as it began
    v.next();
    await vi.waitFor(() => expect(v['ctrl'].turns).toHaveLength(0), { timeout: 5000 });
    const poses = onEndMove.mock.calls.map(([p]) => p as { transform: string; hidden: boolean });
    const turned = poses
      .filter((p) => p.transform)
      .map((p) => Number(/rotateY\((-?[\d.e-]+)rad\)/.exec(p.transform)![1]));
    expect(turned.length).toBeGreaterThan(3);
    expect(turned).toEqual([...turned].sort((a, b) => b - a)); // 0 to -π, towards the reader
    expect(poses.at(-1)).toEqual({ transform: '', hidden: true });
    v.goTo(4);
    expect(onEndMove).toHaveBeenLastCalledWith({ transform: '', hidden: false });
    close(v);
  });
});

describe('fingers on the Book (#440)', () => {
  /** A viewer of two Pages, its handlers, and its controller. */
  const held = (scale = 1) => {
    const { el, send } = touched(scale);
    const onVerticalDrag = vi.fn();
    const v = new Viewer({ container: el, onVerticalDrag });
    const ctrl = v['ctrl'];
    v.layout(); // the Page fills the 300 × 400 box
    ctrl.reset(2, 0);
    const phases = () => onVerticalDrag.mock.calls.map(([d]) => (d as { phase: string }).phase);
    return { v, ctrl, el, send, down: send('pointerdown'), move: send('pointermove'), phases };
  };

  it('a second finger lets the held Page fall back, and neither finger Turns after that', () => {
    const { v, ctrl, el, down, move } = held();
    expect(el.style.touchAction).toBe('pinch-zoom');
    down({ clientX: 280 });
    move({ clientX: 150, timeStamp: 50 });
    expect(ctrl.pointer?.state).toBe('dragging');
    down({ pointerId: 2, isPrimary: false, clientX: 100 });
    expect(ctrl.pointer).toBeNull();
    expect(ctrl.turns.map((t) => t.target)).toEqual(['flat']);
    move({ clientX: 20, timeStamp: 100 });
    expect([ctrl.pointer, ctrl.index]).toEqual([null, 0]);
    v.dispose();
  });

  // the Switch's cube waits for the end of a drag: without one it stood still for good
  it.each([
    ['the mouse comes back with no button held', 'pointermove', { buttons: 0 }],
    ['the wheel moves with no button held', 'wheel', { buttons: 0, preventDefault: noop }],
    ['the mouse is pressed again', 'pointerdown', {}],
    ['a key is pressed', 'keydown', {}],
    ["the system's menu opens", 'contextmenu', {}],
  ] as const)('a vertical drag whose release never came ends when %s', (_, type, e) => {
    const { v, send, down, move, phases } = held();
    down({ clientX: 280, pointerType: 'mouse' });
    move({ clientX: 280, clientY: 100, timeStamp: 50, pointerType: 'mouse' });
    move({ clientX: 280, clientY: 90, timeStamp: 5000, pointerType: 'mouse' }); // held still for long: no end
    expect(phases()).not.toContain('release');
    send(type)({ pointerType: 'mouse', timeStamp: 6000, ...e });
    expect(phases().filter((p) => p !== 'move')).toEqual(['release']);
    v.dispose();
  });

  it.each([
    ['jumps to another Page', (v: InstanceType<typeof Viewer>) => v.goTo(1)],
    ['closes', (v: InstanceType<typeof Viewer>) => v.dispose()],
  ])('a vertical drag is cancelled when the viewer %s', (_, end) => {
    const { v, down, move, phases } = held();
    down({ clientX: 280 });
    move({ clientX: 280, clientY: 100, timeStamp: 50 });
    end(v);
    expect(phases().at(-1)).toBe('cancel');
  });

  it('zoomed in, a finger moves the view and a mouse still Turns', () => {
    const { v, ctrl, el, down } = held(2);
    expect(el.style.touchAction).toBe('pan-x pan-y pinch-zoom');
    down({ clientX: 280 });
    expect(ctrl.pointer).toBeNull();
    down({ clientX: 280, pointerType: 'mouse' });
    expect(ctrl.pointer?.id).toBe(1);
    v.dispose();
  });
});

describe('Viewer: the back and the bend of a Turning Page (#509)', () => {
  type Uniforms = Record<string, { value: unknown }>;
  const backOf = (u: Uniforms) => ({
    paper: (u.uPaper!.value as InstanceType<typeof Vector3>).toArray(),
    backWhite: u.uBackWhite!.value,
  });
  /** A Book open at `index` that Turns `step`, on the first frame of that Turn. */
  const turned = async (index: number, layout: 'single' | 'spread', step: 'next' | 'prev' = 'next') => {
    const v = new Viewer({ container: container(), params: { ...DEFAULTS, layout } });
    v.setAspect(0.75, 0.75, 0.8);
    vi.spyOn(v.textures, 'load').mockImplementation(async (pages) => {
      v.textures.urls = pages.map(String);
    });
    vi.spyOn(v.textures, 'has').mockReturnValue(true);
    vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    vi.spyOn(v.textures, 'get').mockReturnValue(null);
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => (setTimeout(() => f(performance.now()), 0), 1));
    await v.setPages(['p0', 'p1', 'p2', 'p3', 'p4'], index, 'back');
    vi.stubGlobal('requestAnimationFrame', () => 1);
    v[step]();
    const render = vi.spyOn(v.renderer, 'render');
    v.draw();
    return { v, render };
  };
  /** What the Sheet that Turns on from `index` is drawn with. */
  const turning = async (index: number, layout: 'single' | 'spread') => {
    const { v, render } = await turned(index, layout);
    const drawn = render.mock.lastCall![0] as unknown as { material: { uniforms: Uniforms } };
    const u = drawn.material.uniforms;
    const look = {
      ...backOf(u),
      selfShadow: u.uSelfShadow!.value,
      highlight: u.uHighlight!.value,
    };
    const seen = { board: (u.uStiff!.value as number) >= 0, printed: u.uHasBack!.value === 1 };
    v.dispose();
    return { look, seen };
  };
  const before = { paper: [1, 1, 1], backWhite: 0.8, selfShadow: 0.2, highlight: 0.1 };

  it('where one Page is shown, are warm paper with a deeper shade and a clearer light', async () => {
    const { look, seen } = await turning(1, 'single');
    expect(seen).toEqual({ board: false, printed: false });
    expect(look).toEqual({ paper: [0.955, 0.905, 0.82], backWhite: 0.93, selfShadow: 0.32, highlight: 0.13 });
  });

  it.each([
    ['a printed back in a Spread', 1, 'spread', { board: false, printed: true }],
    ["a Spread's last Sheet, its back see-through", 2, 'spread', { board: false, printed: false }],
    ["a Spread's Cover", 0, 'spread', { board: true, printed: true }],
    ['the Cover where one Page is shown', 0, 'single', { board: true, printed: false }],
    ['the back Board where one Page is shown', 5, 'single', { board: true, printed: true }],
  ] as const)('%s is drawn as before', async (_, index, layout, kind) => {
    const { look, seen } = await turning(index, layout);
    expect(seen).toEqual(kind);
    expect(look).toEqual(before);
  });

  // the closed Book opens again: the last Page's back lies on the left, and jumped from white to warm as it Turned
  it.each([
    ['is the same warm paper where one Page is shown', 6, 'single', { paper: [0.955, 0.905, 0.82], backWhite: 0.93 }],
    ["stays white in a Spread, the last Sheet's", 4, 'spread', { paper: [1, 1, 1], backWhite: 0.8 }],
  ] as const)('the back that lies on the left %s', async (_, index, layout, back) => {
    const { v } = await turned(index, layout, 'prev');
    const left = v['underLeft'];
    const u = left.material.uniforms as Uniforms;
    expect([left.visible, u.uSeeThrough!.value]).toEqual([true, 1]);
    expect(backOf(u)).toEqual(back);
    v.dispose();
  });
});

describe('Viewer: a closed Book is large, and the camera brings it to its place (#426)', () => {
  // a screen of 600 × 400 with the Book's box in the middle of it
  const large = () => ({ x: -50, y: -50, w: 600, h: 500 });
  const open = async (index: number, opts: Partial<ConstructorParameters<typeof Viewer>[0]> = {}) => {
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => (setTimeout(() => f(performance.now()), 0), 1));
    const v = new Viewer({ container: container(), room: large, ...opts });
    v.setAspect(0.75, 0.75, 0.8);
    vi.spyOn(v.textures, 'load').mockImplementation(async (pages) => {
      v.textures.urls = pages.map(String);
    });
    vi.spyOn(v.textures, 'has').mockReturnValue(true);
    vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    vi.spyOn(v.textures, 'get').mockReturnValue(null);
    await v.setPages(['p0', 'p1', 'p2', 'p3'], index, 'back');
    const sy = () => v.camera.view!.fullHeight && 401 / v.camera.view!.height; // the canvas is a px larger than the screen
    return { v, sy };
  };
  const close = (v: InstanceType<typeof Viewer>) => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    v.dispose();
  };

  it('shows the End card under the last Page also while the Cover has not settled yet: quick presses (#425)', async () => {
    const onEndMove = vi.fn();
    const { v } = await open(0, { onEndMove });
    const hidden = () => (onEndMove.mock.lastCall?.[0] as { hidden: boolean }).hidden;
    v.next();
    await vi.waitFor(() => expect(v['ctrl'].closed().front).toBeLessThan(0.9));
    expect(hidden()).toBe(true);
    for (let i = 0; i < 3; i++) v.next();
    v.draw();
    expect(v['ctrl'].closed().front).toBeGreaterThan(0);
    expect(hidden()).toBe(false);
    close(v);
  });

  it.each([
    ['opens at the Cover', 0, 'next'],
    ['closes on the Back cover', 4, 'next'],
    ['closes on the Cover', 1, 'prev'],
  ] as const)('%s with the drawing buffer never resized', async (_, index, step) => {
    const { v, sy } = await open(index);
    const r = v.renderer as unknown as { resized: number };
    const resized = r.resized;
    const sizes = new Set([sy()]);
    vi.spyOn(v.camera, 'setViewOffset').mockImplementation(function (this: unknown, ...a) {
      Object.assign(v.camera.view!, { height: a[5], width: a[4] });
      sizes.add(sy());
    });
    v[step]();
    await vi.waitFor(() => expect(v['ctrl'].turns).toHaveLength(0), { timeout: 5000 });
    expect(sizes.size).toBeGreaterThan(5);
    expect(r.resized).toBe(resized);
    if (index === 0) expect(sy()).toBeCloseTo(1, 9);
    else expect(sy()).toBeGreaterThan(1.05);
    close(v);
  });

  it('leaves no Sheet out as off the screen: a Turned one lies where three.js does not expect it', async () => {
    const { v } = await open(4);
    const render = vi.spyOn(v.renderer, 'render');
    v.setStill(true); // draws the closed Back cover
    const sheets = render.mock.calls.map(([drawn]) => drawn as { isMesh?: boolean; frustumCulled: boolean });
    const drawn = sheets.flatMap((s) => (s.isMesh ? [s] : (s as unknown as { children: typeof sheets }).children));
    expect(drawn.length).toBeGreaterThan(1);
    expect(drawn.filter((m) => m.frustumCulled)).toEqual([]);
    close(v);
  });

  it('after a Switch it starts at the size of the open Book, and grows, waiting while the cube stands in', async () => {
    const onTurning = vi.fn();
    const { v, sy } = await open(0, { onTurning });
    const whole = sy();
    v.setStill(true, 0);
    expect(sy()).toBeCloseTo(1, 9);
    expect(v.grown).toBe(0);
    v.setStill(false);
    expect(onTurning).toHaveBeenLastCalledWith(true); // the host hides its own, large picture
    await vi.waitFor(() => expect(v.grown).toBeGreaterThan(0));
    v.setStill(true); // another Switch
    const at = v.grown;
    await new Promise((r) => setTimeout(r, 30));
    expect(v.grown).toBe(at);
    v.setStill(false);
    await vi.waitFor(() => expect(v.grown).toBe(1), { timeout: 5000 });
    expect(onTurning).toHaveBeenLastCalledWith(false);
    expect(sy()).toBeCloseTo(whole, 9);
    close(v);
  });

  it('an open Book, or one under reduced motion, has nothing to grow', async () => {
    const book = await open(2);
    book.v.setStill(true, 0);
    book.v.setStill(false);
    expect(book.v.grown).toBe(1);
    close(book.v);
    const reduced = await open(0, { params: { ...DEFAULTS, omega: 1000, jumpZoom: true } });
    reduced.v.setStill(true, 0);
    reduced.v.setStill(false);
    expect(reduced.v.grown).toBe(1);
    close(reduced.v);
  });
});

describe('Viewer: opening and closing end exactly where the open and the closed Book stand (#426)', () => {
  afterEach(() => void vi.useRealTimers());
  // each screen, then the same turned or made smaller, with the Book's box in it as the site lays it out
  const PHONE = { w: 390, h: 844, box: [4, 44, 382, 756] } as const;
  const ON_ITS_SIDE = { w: 844, h: 390, box: [48, 0, 748, 346] } as const;
  const DESKTOP = { w: 1280, h: 800, box: [4, 122, 1228, 630] } as const;
  const SMALLER = { w: 1024, h: 768, box: [4, 122, 972, 598] } as const;
  const shapes = {
    portrait: { aspect: 0.7917, coverAspect: 0.797, backAspect: 0.81 },
    landscape: { aspect: 1.284, coverAspect: 1.222, backAspect: 1.3 },
  };

  it.each([
    ['a phone, then on its side', 'portrait', 'single', PHONE, ON_ITS_SIDE],
    ['a phone, then on its side', 'landscape', 'single', PHONE, ON_ITS_SIDE],
    ['a desktop, then a smaller window', 'portrait', 'spread', DESKTOP, SMALLER],
    ['a desktop, then a smaller window', 'landscape', 'spread', DESKTOP, SMALLER],
  ] as const)('%s, a %s Book', async (_, name, layout, screen, other) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let now: typeof PHONE | typeof ON_ITS_SIDE | typeof DESKTOP | typeof SMALLER = screen;
    let resized!: () => void;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(f: () => void) {
          resized = f;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => setTimeout(() => f(performance.now()), 16));
    const el = container();
    el.getBoundingClientRect = () => {
      const [left, top, width, height] = now.box;
      return { left, top, width, height } as DOMRect;
    };
    const resize = (to: typeof now) => {
      now = to;
      Object.assign(window, { innerWidth: to.w, innerHeight: to.h });
    };
    resize(screen);
    const room = () => ({ x: -now.box[0], y: -now.box[1], w: now.w, h: now.h });
    const v = new Viewer({ container: el, room, params: { ...DEFAULTS, layout } });
    const shape = shapes[name];
    v.setAspect(shape.aspect, shape.coverAspect, shape.backAspect);
    vi.spyOn(v.textures, 'load').mockImplementation(async (pages) => {
      v.textures.urls = pages.map(String);
    });
    vi.spyOn(v.textures, 'has').mockReturnValue(true);
    vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    vi.spyOn(v.textures, 'get').mockReturnValue(null);
    await Promise.all([v.setPages(['p0', 'p1', 'p2', 'p3', 'p4'], 0, 'back'), vi.advanceTimersByTimeAsync(1000)]);

    /** Where the camera shows the Board or the Page from `x0` to `x1` (in Pages from the spine), `rim` past the Page above and below. */
    const seen = (x0: number, x1: number, rim: number) => {
      const { pageH } = v['view'];
      const { w, h, left, top } = v['window'];
      v.camera.updateMatrixWorld(); // the renderer would
      const at = (x: number, y: number) => {
        const p = new Vector3(x, y, 0).project(v.camera);
        return [((p.x + 1) / 2) * w - left, ((1 - p.y) / 2) * h - top] as const;
      };
      const [[x, y], [right, bottom]] = [at(x0, pageH + rim), at(x1, -rim)];
      return { x, y, w: right - x, h: bottom - y };
    };
    const lies = (where: string, side: 'open' | 'front' | 'back') => {
      for (const to of [screen, other, screen]) {
        resize(to);
        resized();
        const [, , w, h] = to.box;
        const places = bookPlaces(shape, { w, h, room: room() }, layout === 'spread');
        const { board, coverW, backW } = v['view'];
        const { fit } = places;
        const left = layout === 'spread' ? fit.x + fit.pageW : fit.x;
        const is = { open: seen(0, 1, 0), front: seen(0, coverW, board), back: seen(-backW, 0, board) }[side];
        const open = { x: left, y: fit.y, w: fit.pageW, h: fit.h };
        const want = { open, front: places.front.large, back: places.back.large }[side];
        for (const k of ['x', 'y', 'w', 'h'] as const)
          expect(is[k], `${where}, ${to.w}×${to.h}: ${k}`).toBeCloseTo(want[k], 3);
      }
    };
    /** Turns with the motion to its end. */
    const turn = async (step: 'next' | 'prev') => {
      v[step]();
      expect(v['ctrl'].turns).not.toHaveLength(0);
      await vi.advanceTimersByTimeAsync(4000);
      expect(v['ctrl'].turns).toHaveLength(0);
    };
    await turn('next');
    lies('opened', 'open');
    await turn('prev');
    lies('closed on the Cover', 'front');
    for (let i = 0; i < v.sheetCount; i++) await turn('next');
    lies('closed on the Back cover', 'back');
    await turn('prev');
    lies('open at the End card', 'open');
    vi.stubGlobal('requestAnimationFrame', () => 1);
    v.dispose();
  });
});

describe('Viewer: a picture that failed to load (#450)', () => {
  it('is asked for again a few times, further and further apart, never in a Turn or a Switch, and once the browser is online', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 10));
    const on: Record<string, () => void> = {};
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, f: unknown) => {
      on[type] = f as () => void;
    });
    const v = new Viewer({ container: container() });
    vi.spyOn(v.textures, 'load').mockImplementation(async () => void (v.textures.urls = ['p0', 'p1', 'p2']));
    vi.spyOn(v.textures, 'prepare').mockResolvedValue();
    vi.spyOn(v.textures, 'get').mockImplementation(() => ({}) as never);
    vi.spyOn(v.textures, 'failed', 'get').mockReturnValue([1]);
    const asked: number[] = [];
    // only the calls that ask for failed pictures
    const upgrade = vi
      .spyOn(v.textures, 'upgrade')
      .mockImplementation(async (...[, , , , retry]) => (retry && asked.push(Date.now()), false));
    void v.setPages(['p0', 'p1', 'p2']);
    await vi.advanceTimersByTimeAsync(500);
    upgrade.mockClear();
    asked.length = 0;

    const start = Date.now();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const gaps = asked.map((t, i) => t - (asked[i - 1] ?? start));
    expect(asked.length).toBeGreaterThanOrEqual(5);
    expect(asked.length).toBeLessThanOrEqual(8); // a few times, not for ever
    expect(gaps.slice(1).every((g, i) => g >= gaps[i]!)).toBe(true);

    asked.length = 0;
    const moving = vi.spyOn(v as unknown as { moving: boolean }, 'moving', 'get').mockReturnValue(true);
    on.online!();
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toEqual([]);
    moving.mockReturnValue(false);
    v.setPaused(true); // the Switch's cube turns over it
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toEqual([]);
    v.setPaused(false);
    await vi.advanceTimersByTimeAsync(50);
    expect(asked).toHaveLength(1);

    v.dispose();
    asked.length = 0;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual([]);
    vi.useRealTimers();
    vi.stubGlobal('requestAnimationFrame', () => 1);
  });
});
