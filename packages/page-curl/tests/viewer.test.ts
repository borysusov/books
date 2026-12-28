import { afterEach, describe, expect, it, vi } from 'vitest';

/** The GPU: `busy` while it still compiles the shaders (#384). */
const gpu = vi.hoisted(() => ({ busy: false }));

// No WebGL in Node: a renderer that throws once its context is released, as the browser's does (#210)
vi.mock('three', async (actual) => ({
  ...(await actual<typeof import('three')>()),
  WebGLRenderer: class {
    static made = 0;
    lost = false;
    domElement = Object.assign(new EventTarget(), { style: {}, remove: () => {} });
    constructor() {
      (this.constructor as unknown as { made: number }).made++;
    }
    getContext() {
      return {
        isContextLost: () => this.lost,
      };
    }
    setScissorTest() {}
    setScissor() {}
    async compileAsync() {
      while (gpu.busy) await new Promise((r) => setTimeout(r, 1));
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

/** The pictures: `held` ones come in when the test says so, `missing` ones fail. */
const pictures = vi.hoisted(() => ({ held: new Map<string, Promise<void>>(), missing: new Set<string>() }));
vi.mock('../src/core/raster-worker', () => ({
  raster: async ({ url }: { url: string }) => ({ url }),
}));
/** The pictures handed to each renderer's GPU; and what else happens then. */
const handed = vi.hoisted(() => new Map<unknown, string[]>());
const onHanded = vi.hoisted(() => ({ call: (url: string) => void url }));
vi.mock('../src/core/page-texture', async () => {
  const { Texture } = await import('three');
  return {
    pageTexture: (renderer: unknown, { url }: { url: string }) => {
      handed.set(renderer, [...(handed.get(renderer) ?? []), url]);
      onHanded.call(url);
      return new Texture();
    },
  };
});
const asked: string[] = [];
vi.stubGlobal('fetch', async (url: string) => {
  asked.push(url);
  await pictures.held.get(url);
  return { ok: !pictures.missing.has(url), status: 404, blob: async () => ({ url }) };
});
const hold = (url: string) => {
  let comes!: () => void;
  pictures.held.set(url, new Promise((done) => (comes = done)));
  return comes;
};

const { Viewer } = await import('../src/core/viewer');
const { warmUp } = await import('../src/core/gpu-setup');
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
    toggleAttribute: noop,
    getBoundingClientRect: () => ({ width: 300, height: 400, left: 0, top: 0 }),
  }) as unknown as HTMLElement;

const endCard = () => ({ style: {} as CSSStyleDeclaration }) as HTMLElement;
vi.stubGlobal('screen', { width: 1280, height: 800 });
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
vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));

/** Frames come by the clock, or, stopped, never. */
const stopFrames = () => vi.stubGlobal('requestAnimationFrame', () => 1);
const runFrames = () =>
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => setTimeout(() => f(performance.now()), 0));
afterEach(() => {
  vi.restoreAllMocks();
  stopFrames();
  pictures.held.clear();
  pictures.missing.clear();
  asked.length = 0;
});

type Options = Partial<ConstructorParameters<typeof Viewer>[0]>;
const makeViewer = (opts: Options = {}) => new Viewer({ container: container(), end: endCard(), ...opts });
let books = 0;
/** A Book of `n` Pages, whose pictures no other test has loaded. */
const bookOf = (n: number, more: object = {}) => {
  const slug = `book${++books}`;
  const pages = Array.from({ length: n }, (_, i) => `/${slug}/p${i}`);
  return { pages, aspect: 0.75, coverAspect: 0.75, backAspect: 0.8, layout: 'single' as const, ...more };
};
const withBack = (n: number, more: object = {}) => bookOf(n, { back: `/back${books}`, ...more });
/** A viewer of `book`, shown at `index` with its first pictures in. */
const opened = async (book: ReturnType<typeof bookOf>, index = 0, opts: Options = {}) => {
  runFrames();
  const ready = vi.fn();
  const v = makeViewer({ ...opts, onReady: ready });
  v.open(book, index);
  await vi.waitFor(() => expect(ready).toHaveBeenCalled());
  return v;
};
/** The pictures on the GPU. */
const uploaded = (v: InstanceType<typeof Viewer>) => handed.get(v.renderer) ?? [];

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

describe('a new browser: the shaders are ready before a Book is drawn (#384)', () => {
  const later = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  afterEach(() => void (gpu.busy = false));

  it('warmUp resolves only once they are compiled', async () => {
    gpu.busy = true;
    const ready = vi.fn();
    const warm = warmUp().then(ready);
    await later();
    expect(ready).not.toHaveBeenCalled();
    gpu.busy = false;
    await warm;
    expect(ready).toHaveBeenCalledOnce();
    makeViewer().dispose(); // takes the spare one
  });

  it('a viewer opened before that draws nothing, then opens its Book', async () => {
    runFrames();
    gpu.busy = true;
    const onReady = vi.fn();
    const v = makeViewer({ onReady });
    const drawn = vi.spyOn(v.renderer, 'render');
    v.open(bookOf(2), 0);
    await later();
    drawn.mockClear(); // `prime` draws once itself
    await later();
    expect([drawn.mock.calls.length, onReady.mock.calls.length]).toEqual([0, 0]);
    gpu.busy = false;
    await vi.waitFor(() => expect(onReady).toHaveBeenCalledOnce());
    expect(drawn).toHaveBeenCalled();
    stopFrames();
    v.dispose();
  });
});

describe('warmUp (#239)', () => {
  it('makes the renderer ahead, and the next viewer takes it instead of making its own', () => {
    warmUp();
    const made = WebGLRenderer.made;
    warmUp(); // the Shelf shown again keeps the one it has
    makeViewer();
    expect(WebGLRenderer.made).toBe(made);
    makeViewer(); // no spare left: a viewer still gets one
    expect(WebGLRenderer.made).toBe(made + 1);
  });

  it('also makes the GPU query and the screen-sized drawing buffer, so the first layout and texture wait on neither (#254)', () => {
    warmUp();
    const v = makeViewer();
    const r = v['renderer'] as unknown as { queries: number; resized: number };
    expect(r.queries).toBe(1);
    const resized = r.resized;
    v.open(bookOf(2), 0);
    v.layout();
    expect(r.resized).toBe(resized);
  });
});

describe('Viewer.open', () => {
  it('shows the Book once the Pages of its first Turn are on the GPU, one a frame, and says so', async () => {
    const book = bookOf(5);
    const comes = hold(book.pages[2]!);
    runFrames();
    const told: unknown[] = [];
    const v = makeViewer({ onPageChange: (n) => told.push(n), onReady: () => told.push('ready') });
    const drawn = vi.spyOn(v['drawing'], 'draw');
    v.open(book, 0);
    await vi.waitFor(() => expect(uploaded(v)).toEqual(book.pages.slice(0, 2)));
    expect([told, drawn.mock.calls.length, asked.length]).toEqual([[], 0, 3]);
    comes();
    await vi.waitFor(() => expect(told).toEqual([0, 'ready']));
    expect(drawn).toHaveBeenCalled();
    await vi.waitFor(() => expect(new Set(asked)).toEqual(new Set(book.pages))); // the others only now
    stopFrames();
    v.dispose();
  });

  it('a second Book takes the place of the first at once, in the same canvas; only its own pictures show it', async () => {
    const [first, second] = [bookOf(5), bookOf(5)];
    const late = hold(first.pages[2]!);
    const comes = hold(second.pages[3]!);
    runFrames();
    const told: unknown[] = [];
    const v = makeViewer({ onPageChange: (n) => told.push(n), onReady: () => told.push('ready') });
    v.open(first, 0);
    const cleared = vi.spyOn(v.renderer, 'clear');
    v.open(second, 1);
    expect(cleared).toHaveBeenCalled();
    const drawn = vi.spyOn(v['drawing'], 'draw');
    late();
    await vi.waitFor(() => expect(uploaded(v)).toContain(second.pages[1]));
    v.goTo(2);
    expect([told, drawn.mock.calls.length]).toEqual([[], 0]);
    comes();
    await vi.waitFor(() => expect(told).toEqual([2, 'ready']));
    expect(uploaded(v)).not.toContain(first.pages[2]);
    stopFrames();
    v.dispose();
  });

  it('a Turn waits for no picture: the Book shows with it', async () => {
    const book = bookOf(5);
    hold(book.pages[1]!);
    runFrames();
    const told: unknown[] = [];
    const v = makeViewer({ onPageChange: (n) => told.push(n), onReady: () => told.push('ready') });
    v.open(book, 0);
    v.next();
    await vi.waitFor(() => expect(told).toEqual([1, 'ready']));
    stopFrames();
    v.dispose();
  });

  it('does nothing once the viewer is closed while its pictures load (#210)', async () => {
    const book = bookOf(2);
    const comes = hold(book.pages[0]!);
    runFrames();
    const onReady = vi.fn();
    const v = makeViewer({ onReady });
    v.open(book, 0);
    v.dispose(); // Strict Mode's unmount, or a Visitor leaving the Book before it loads
    comes();
    await new Promise((done) => setTimeout(done, 30));
    expect(onReady).not.toHaveBeenCalled();
    expect(uploaded(v)).toEqual([]);
  });

  it('reduced motion ends when the Book opens without it (#457)', () => {
    const v = makeViewer();
    v.open(bookOf(2, { reducedMotion: true }), 0);
    expect(v['stage'].reducedMotion).toBe(true);
    v.open(bookOf(2, { reducedMotion: false }), 0);
    expect(v['stage'].reducedMotion).toBe(false);
    v.dispose();
  });
});

describe('Viewer: pictures', () => {
  it('every Page goes to the GPU once, the nearest first, and stays there however far the Book is Turned', async () => {
    const book = bookOf(9);
    const v = await opened(book, 4);
    await vi.waitFor(() => expect(uploaded(v)).toHaveLength(9));
    expect(uploaded(v).slice(3)).toEqual([6, 2, 7, 1, 8, 0].map((i) => book.pages[i]));
    const textures = book.pages.map((_, i) => v['textures'].get(i));
    for (const to of [0, 8, 4]) v.goTo(to);
    await new Promise((done) => setTimeout(done, 30));
    expect(uploaded(v)).toHaveLength(9);
    expect(book.pages.map((_, i) => v['textures'].get(i))).toEqual(textures);
    stopFrames();
    v.dispose();
  });

  it('while a Page moves only those near go to the GPU, one a frame; none while the host moves something', async () => {
    const book = bookOf(9);
    const comes = book.pages.slice(3).map(hold);
    const v = await opened(book);
    await vi.waitFor(() => expect(uploaded(v)).toHaveLength(3));
    v.setPaused(true);
    comes.forEach((come) => come());
    await new Promise((done) => setTimeout(done, 50));
    expect(uploaded(v)).toHaveLength(3);
    const taken: { page: number; moving: boolean }[] = [];
    vi.spyOn(onHanded, 'call').mockImplementation((url) => {
      taken.push({ page: book.pages.indexOf(url), moving: v['ctrl'].animating });
    });
    v.next();
    v.next();
    v.setPaused(false);
    await vi.waitFor(() => expect(taken).toHaveLength(6), { timeout: 3000 });
    expect(taken.filter(({ moving }) => moving).map(({ page }) => page)).toEqual([3, 4]);
    stopFrames();
    v.dispose();
  });

  it('opens the Book anew, where it was, when the browser gives the GPU back', async () => {
    const book = bookOf(3);
    const v = await opened(book, 1);
    await vi.waitFor(() => expect(uploaded(v)).toHaveLength(3));
    v.renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    await vi.waitFor(() => expect(uploaded(v)).toHaveLength(6));
    expect([v['ctrl'].index, asked.length]).toEqual([1, 3]);
    stopFrames();
    v.dispose();
  });

  it('one that failed holds nothing up, and is asked for again at a Turn and when the browser is online (#450)', async () => {
    const book = bookOf(4);
    pictures.missing.add(book.pages[1]!);
    const on: Record<string, () => void> = {};
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, f: unknown) => {
      on[type] = f as () => void;
    });
    const v = await opened(book);
    const tries = () => asked.filter((url) => url === book.pages[1]).length;
    await vi.waitFor(() => expect(v['textures'].settled(1)).toBe(true));
    const before = tries();
    v.next();
    await vi.waitFor(() => expect(tries()).toBeGreaterThan(before));
    await vi.waitFor(() => expect(v['ctrl'].turns).toHaveLength(0), { timeout: 3000 });
    pictures.missing.clear();
    on.online!();
    await vi.waitFor(() => expect(uploaded(v)).toContain(book.pages[1]));
    stopFrames();
    v.dispose();
  });
});

describe('Viewer: a Book with a Back cover (#425)', () => {
  it('has one more step than its Pages, and closes on the Back cover, which fills its Board', async () => {
    const onPageChange = vi.fn();
    const v = await opened(withBack(4), 4, { onPageChange });
    expect(v.sheetCount).toBe(5); // four Pages, one at a time, and the back Board
    v.goTo(5);
    expect(onPageChange).toHaveBeenLastCalledWith(5);
    const { w, h, fill } = v['textureOf'](4, v['places']!);
    expect(fill).toBe(true);
    expect(w / h).toBeCloseTo(0.8, 1);
    stopFrames();
    v.dispose();
  });

  it('has the Back cover ready before the Turn that shows it, not at the Cover', async () => {
    const v = await opened(withBack(4), 4);
    expect([v['order'].near(4).includes(4), v['order'].near(0).includes(4)]).toEqual([true, false]);
    stopFrames();
    v.dispose();
  });

  it('lays the End card flat, turns it with the Board, then hides it under it', async () => {
    const end = endCard();
    const v = await opened(withBack(4), 4, { end });
    expect(end.style).toMatchObject({ visibility: '', transform: '', opacity: '' });
    const angles: number[] = [];
    const lie = v['end'].lie.bind(v['end']);
    vi.spyOn(v['end'], 'lie').mockImplementation((transform, covered) => {
      if (transform) angles.push(Number(/rotateY\((-?[\d.e-]+)rad\)/.exec(transform)![1]));
      lie(transform, covered);
    });
    v.next();
    await vi.waitFor(() => expect(v['ctrl'].turns).toHaveLength(0), { timeout: 5000 });
    expect(angles.length).toBeGreaterThan(3);
    expect(angles).toEqual([...angles].sort((a, b) => b - a)); // 0 to -π, towards the reader
    expect(end.style).toMatchObject({ transform: '', opacity: '0.002', pointerEvents: 'none' });
    v.goTo(4);
    expect(end.style).toMatchObject({ transform: '', opacity: '', pointerEvents: '' });
    v.open(withBack(4), 0);
    expect(end.style.visibility).toBe('hidden'); // the next Book's, until that shows
    stopFrames();
    v.dispose();
  });
});

describe('fingers on the Book (#440)', () => {
  /** A viewer of two Pages, its handlers, and its controller. */
  const held = (scale = 1) => {
    const { el, send } = touched(scale);
    const onVerticalDrag = vi.fn();
    const v = makeViewer({ container: el, onVerticalDrag });
    const ctrl = v['ctrl'];
    v.open(bookOf(2), 0); // the Page fills the 300 × 400 box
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
  it('a vertical drag whose release never came ends as the mouse moves with its button up', () => {
    const { v, down, move, phases } = held();
    down({ clientX: 280, pointerType: 'mouse' });
    move({ clientX: 280, clientY: 100, timeStamp: 50, pointerType: 'mouse' });
    move({ clientX: 280, clientY: 90, timeStamp: 5000, pointerType: 'mouse' }); // held still for long: no end
    expect(phases()).not.toContain('release');
    move({ clientX: 280, pointerType: 'mouse', timeStamp: 6000, buttons: 0 });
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
    const v = await opened(withBack(5, { layout }), index);
    stopFrames();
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
    const left = v['drawing']['underLeft'];
    const u = left.material.uniforms as Uniforms;
    expect([left.visible, u.uSeeThrough!.value]).toEqual([true, 1]);
    expect(backOf(u)).toEqual(back);
    v.dispose();
  });
});

describe('Viewer: a closed Book is large, and the camera brings it to its place (#426)', () => {
  // a screen of 600 × 400 with the Book's box in the middle of it
  const large = () => ({ x: -50, y: -50, w: 600, h: 500 });
  const open = async (index: number, opts: Options = {}) => {
    const v = await opened(withBack(4), index, { room: large, ...opts });
    const sy = () => v.camera.lens.view!.fullHeight && 401 / v.camera.lens.view!.height; // the canvas is a px larger than the screen
    return { v, sy };
  };
  const close = (v: InstanceType<typeof Viewer>) => {
    stopFrames();
    v.dispose();
  };

  it('shows the End card under the last Page also while the Cover has not settled yet: quick presses (#425)', async () => {
    const end = endCard();
    const { v } = await open(0, { end });
    const hidden = () => end.style.opacity !== '';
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
    vi.spyOn(v.camera.lens, 'setViewOffset').mockImplementation(function (this: unknown, ...a) {
      Object.assign(v.camera.lens.view!, { height: a[5], width: a[4] });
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
    v.draw(); // the open Book
    const sheets = render.mock.calls.map(([drawn]) => drawn as { isMesh?: boolean; frustumCulled: boolean });
    const drawn = sheets.flatMap((s) => (s.isMesh ? [s] : (s as unknown as { children: typeof sheets }).children));
    expect(drawn.length).toBeGreaterThan(1);
    expect(drawn.filter((m) => m.frustumCulled)).toEqual([]);
    close(v);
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
    const shape = shapes[name];
    const v = makeViewer({ container: el, room });
    v.open(withBack(5, { layout, ...shape }), 0);
    await vi.advanceTimersByTimeAsync(1000);

    /** Where the camera shows the Board or the Page from `x0` to `x1` (in Pages from the spine), `rim` past the Page above and below. */
    const seen = (x0: number, x1: number, rim: number) => {
      const { pageH } = v['stage'];
      const { w, h, left, top } = v.camera.window;
      v.camera.lens.updateMatrixWorld(); // the renderer would
      const at = (x: number, y: number) => {
        const p = new Vector3(x, y, 0).project(v.camera.lens);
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
        const { board = 0, coverW = 1, backW = 1 } = v['stage'];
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
    stopFrames();
    v.dispose();
  });
});
