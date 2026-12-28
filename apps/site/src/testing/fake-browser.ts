// A small browser for unit tests of the Book screens: just what react-dom, the screens and the curl touch, with a WebGL
// renderer that draws nothing. It lays nothing out: `layout` says where each element is. Every clock is vitest's fake
// one, so a Turn or a Switch takes milliseconds. What needs a real layout or real pixels stays a browser test (ADR-0009).
import { vi } from 'vitest';

type Listener = (e: FakeEvent) => void;
type Rect = { x: number; y: number; w: number; h: number };
const noop = () => {};

export class FakeEvent {
  defaultPrevented = false;
  cancelBubble = false;
  bubbles = true;
  target: unknown = null;
  currentTarget: unknown = null;
  timeStamp = performance.now();
  constructor(
    readonly type: string,
    init: Record<string, unknown> = {},
  ) {
    Object.assign(this, init);
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  stopPropagation() {
    this.cancelBubble = true;
  }
}
class FakeKeyboardEvent extends FakeEvent {}

/** Listeners by type and phase, as an EventTarget keeps them. */
class Target {
  private heard: { type: string; f: Listener; capture: boolean }[] = [];
  addEventListener(type: string, f: Listener, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === 'object' ? !!options.capture : !!options;
    if (!this.heard.some((h) => h.type === type && h.f === f && h.capture === capture))
      this.heard.push({ type, f, capture });
  }
  removeEventListener(type: string, f: Listener, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === 'object' ? !!options.capture : !!options;
    this.heard = this.heard.filter((h) => h.type !== type || h.f !== f || h.capture !== capture);
  }
  hear(e: FakeEvent, capture: boolean) {
    e.currentTarget = this;
    for (const h of [...this.heard]) if (h.type === e.type && h.capture === capture) h.f(e);
  }
}

class FakeNode extends Target {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  nodeValue: string | null = null;
  constructor(
    readonly nodeType: number,
    readonly nodeName: string,
    public ownerDocument: FakeNode | null,
  ) {
    super();
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes.at(-1) ?? null;
  }
  get nextSibling(): FakeNode | null {
    const s = this.parentNode?.childNodes;
    return s ? (s[s.indexOf(this) + 1] ?? null) : null;
  }
  get parentElement(): FakeElement | null {
    return this.parentNode instanceof FakeElement ? this.parentNode : null;
  }
  get children(): FakeElement[] {
    return this.childNodes.filter((c) => c instanceof FakeElement);
  }
  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }
  appendChild(c: FakeNode) {
    return this.insertBefore(c, null);
  }
  insertBefore(c: FakeNode, ref: FakeNode | null) {
    c.remove();
    this.childNodes.splice(ref ? this.childNodes.indexOf(ref) : this.childNodes.length, 0, c);
    c.parentNode = this;
    return c;
  }
  append(...cs: FakeNode[]) {
    for (const c of cs) this.appendChild(c);
  }
  after(c: FakeNode) {
    this.parentNode?.insertBefore(c, this.nextSibling);
  }
  replaceChildren(...cs: FakeNode[]) {
    for (const c of [...this.childNodes]) c.remove();
    this.append(...cs);
  }
  replaceWith(c: FakeNode) {
    this.parentNode?.insertBefore(c, this);
    this.remove();
  }
  removeChild(c: FakeNode) {
    this.childNodes = this.childNodes.filter((x) => x !== c);
    c.parentNode = null;
    return c;
  }
  remove() {
    this.parentNode?.removeChild(this);
  }
  contains(other: FakeNode | null): boolean {
    return !!other && (other === this || this.contains(other.parentNode));
  }
  set textContent(t: string) {
    this.replaceChildren(...(t ? [text(t)] : []));
  }
  get textContent(): string {
    return this.nodeValue ?? this.childNodes.map((c) => c.textContent).join('');
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.children.flatMap((c) => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]);
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

const VOID = ['BR', 'IMG', 'INPUT', 'LINK', 'META'];
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'" };
const plain = (t: string) => t.replace(/&(\w+|#x27);/g, (all, name: string) => ENTITIES[name] ?? all);
/** Puts `html`, as React's server writes it, into `host`: a page before its script has run. */
export function fromHtml(host: FakeElement, html: string) {
  let at: FakeNode = host;
  for (const [, comment, end, tag, attrs, words] of html.matchAll(
    /<!--(.*?)-->|<\/([\w-]+)>|<([\w-]+)((?:\s[^\s=>]+="[^"]*")*)\s*\/?>|([^<]+)/gs,
  )) {
    if (comment !== undefined) at.appendChild(Object.assign(new FakeNode(8, '#comment', doc), { data: comment }));
    else if (end) at = at.parentNode!;
    else if (words) at.appendChild(text(plain(words)));
    else {
      const el = new FakeElement(tag!);
      for (const [, name, value] of attrs!.matchAll(/([^\s=]+)="([^"]*)"/g)) el.setAttribute(name!, plain(value!));
      at.appendChild(el);
      if (!VOID.includes(el.nodeName)) at = el;
    }
  }
}

/** `tag`, `.class`, `[name]`, `[name=value]`, joined; no `>`, `+` or `:`, which match nothing. */
const matchesOne = (el: FakeElement, simple: string) => {
  const parts = simple.match(/^[\w-]+|\.[\w-]+|\[[^\]]+\]/g) ?? [];
  if (parts.join('') !== simple) return false;
  return parts.every((part) => {
    if (part[0] === '.') return el.className.split(/\s+/).includes(part.slice(1));
    if (part[0] !== '[') return el.nodeName === part.toUpperCase();
    const [name, value] = part.slice(1, -1).split('=') as [string, string?];
    return value === undefined ? el.hasAttribute(name) : el.getAttribute(name) === value.replace(/"/g, '');
  });
};

/** An element's style: the properties set, by either way of setting them. */
const makeStyle = () => {
  const style: Record<string, unknown> = {};
  const hidden = (name: string, value: unknown) => Object.defineProperty(style, name, { value, enumerable: false });
  hidden('setProperty', (name: string, value: string) => (style[name] = value));
  hidden('removeProperty', (name: string) => delete style[name]);
  hidden('getPropertyValue', (name: string) => style[name] ?? '');
  return style as Record<string, string | undefined>;
};

/** An animation of `animate`: it runs by the clock, and stays on its last frame (`fill`) until it is cancelled. */
class Run {
  playState = 'running';
  finished: Promise<void>;
  onfinish: (() => void) | null = null;
  private finish!: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private startTime = performance.now();
  /** The time it was put at. */
  private putAt?: number;
  constructor(
    readonly frames: Keyframe[],
    readonly duration: number,
    private readonly remove: () => void,
  ) {
    this.finished = new Promise((done) => (this.finish = done));
    this.endIn(duration);
  }
  private endIn(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.playState = 'finished';
      this.finish();
      this.onfinish?.();
    }, ms);
  }
  get currentTime() {
    return this.putAt ?? Math.min(this.duration, performance.now() - this.startTime);
  }
  set currentTime(ms: number) {
    this.putAt = ms;
  }
  pause() {
    this.playState = 'paused';
    clearTimeout(this.timer);
  }
  play() {
    this.playState = 'running';
    this.startTime = performance.now();
    this.endIn(this.duration);
  }
  /** Back to the start, in the time it has run. */
  reverse() {
    this.endIn(performance.now() - this.startTime);
  }
  cancel() {
    clearTimeout(this.timer);
    this.playState = 'idle';
    this.finish(); // a browser rejects; both end the wait
    this.remove();
  }
}

export class FakeElement extends FakeNode {
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  style = makeStyle();
  attrs = new Map<string, string>();
  scrollHeight = 0;
  clientHeight = 0;
  width = 0;
  height = 0;
  /** On a canvas: the address of the picture drawn on it. */
  picture = '';
  /** What moves on it now, as `animate` was asked. */
  animations: Run[] = [];
  constructor(tag: string) {
    super(1, tag.toUpperCase(), doc);
  }
  get tagName() {
    return this.nodeName;
  }
  get className() {
    return this.attrs.get('class') ?? '';
  }
  set className(c: string) {
    this.attrs.set('class', c);
  }
  dataset = new Proxy({} as Record<string, string | undefined>, {
    get: (_, k) => this.attrs.get(dataName(k)),
    has: (_, k) => this.attrs.has(dataName(k)),
    set: (_, k, v) => (this.attrs.set(dataName(k), String(v)), true),
    deleteProperty: (_, k) => (this.attrs.delete(dataName(k)), true),
  });
  get attributes() {
    return [...this.attrs].map(([name, value]) => ({ name, value }));
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v));
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  toggleAttribute(k: string, on = !this.attrs.has(k)) {
    if (on) this.attrs.set(k, '');
    else this.attrs.delete(k);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  hasAttribute(k: string) {
    return this.attrs.has(k);
  }
  matches(selector: string): boolean {
    return selector.split(',').some((one) => {
      const chain = one.trim().split(/\s+/);
      if (!matchesOne(this, chain.at(-1)!)) return false;
      const above = chain.slice(0, -1).join(' ');
      return !above || !!this.parentElement?.closest(above);
    });
  }
  closest(selector: string): FakeElement | null {
    return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
  }
  getBoundingClientRect() {
    const { x, y, w, h } = place(this);
    return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h };
  }
  animate(frames: Keyframe[], { duration }: { duration: number }) {
    const run = new Run(frames, duration, () => (this.animations = this.animations.filter((a) => a !== run)));
    this.animations.push(run);
    return run;
  }
  getAnimations({ subtree }: { subtree?: boolean } = {}): Run[] {
    const below = subtree
      ? this.childNodes.flatMap((c) => (c instanceof FakeElement ? c.getAnimations({ subtree }) : []))
      : [];
    return [...this.animations, ...below];
  }
  get offsetWidth() {
    return place(this).w;
  }
  get offsetHeight() {
    return place(this).h;
  }
  checkVisibility(): boolean {
    return this.style.display !== 'none' && (this.parentElement?.checkVisibility() ?? true);
  }
  cloneNode(deep = false): FakeElement {
    const copy = this.nodeName === 'IMG' ? new FakeImage() : new FakeElement(this.nodeName);
    for (const [k, v] of this.attrs) copy.attrs.set(k, v);
    Object.assign(copy.style, this.style);
    if (deep)
      copy.append(
        ...this.childNodes.map((c) => (c instanceof FakeElement ? c.cloneNode(true) : text(c.nodeValue ?? ''))),
      );
    return copy;
  }
  getContext() {
    const drawImage = (img: { src: string }) => (this.picture = img.src);
    const getImageData = () => ({ data: { picture: this.picture } });
    return { fillRect: noop, drawImage, getImageData, clearRect: noop, scale: noop, translate: noop };
  }
  /** React makes a `<script>` this way; its code never runs. */
  set innerHTML(html: string) {
    this.replaceChildren();
    if (this.nodeName !== 'SCRIPT') fromHtml(this, html);
  }
  click() {
    send(this, 'click', { button: 0 });
  }
  focus() {}
  setPointerCapture() {}
  releasePointerCapture() {}
}
const dataName = (k: string | symbol) => `data-${String(k).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

const doc = new FakeNode(9, '#document', null) as FakeNode & Record<string, unknown>;
const text = (t: string) => Object.assign(new FakeNode(3, '#text', doc), { nodeValue: t });

/**
 * The pictures asked for so far, by their address; `held` ones come in only once their promise resolves, and fail if it
 * rejects. `fetched`: those asked for with `fetch`, whose Blob has the address `blob:…`.
 */
export const pictures: string[] = [];
export const fetched: string[] = [];
export const held = new Map<string, Promise<void>>();
class FakeImage extends FakeElement {
  complete = true;
  naturalWidth = 600;
  naturalHeight = 800;
  alt = '';
  private address = '';
  constructor() {
    super('img');
  }
  get src() {
    return this.address;
  }
  set src(url: string) {
    this.address = url;
    this.attrs.set('src', url);
    pictures.push(url);
  }
  get currentSrc() {
    return this.address;
  }
  override cloneNode() {
    const copy = super.cloneNode() as FakeImage;
    copy.address = this.address; // asks for nothing: the browser has it
    return copy;
  }
  /** Of several copies the browser would take one; which is not the tests' matter. */
  set srcset(copies: string) {
    this.src = copies.split(', ').at(-1)!.split(' ')[0]!;
  }
  decode() {
    return arrival(this.address);
  }
}
const arrival = async (address: string) => {
  for (const [part, come] of held) if (address.includes(part)) await come;
};
/** Of a picture's Blob. */
const createImageBitmap = async ({ url }: { url: string }) => ({ src: url, close: noop });
const fetchPicture = async (url: string) => {
  fetched.push(url);
  await arrival(url);
  return { ok: true, blob: async () => ({ url }) };
};

const screenSize = { w: 1280, h: 800 };
let coarse = false;
let reduce = false;
/** Where an element is on the screen; the whole window where a test says nothing. */
let place: (el: FakeElement) => Rect = () => ({ x: 0, y: 0, ...screenSize });
export const layout = (f: (el: FakeElement, window: { w: number; h: number }) => Rect | undefined) => {
  place = (el) => f(el, screenSize) ?? { x: 0, y: 0, ...screenSize };
};

/** The browser's own zoom, by a pinch; what listens hears of it. */
export function setZoom(scale: number) {
  viewport.scale = scale;
  viewport.hear(new FakeEvent('resize'), false);
}
const viewport = Object.assign(new Target(), { scale: 1 });

/** The media queries the site asks: each feature against the window. */
const FEATURES: Record<string, (value: string) => boolean> = {
  orientation: (v) => (v === 'landscape') === screenSize.w > screenSize.h,
  'min-height': (v) => screenSize.h >= parseFloat(v),
  'max-height': (v) => screenSize.h <= parseFloat(v),
  'max-width': (v) => screenSize.w <= parseFloat(v),
  pointer: (v) => (v === 'coarse') === coarse,
  'prefers-reduced-motion': (v) => (v === 'reduce') === reduce,
};
const matches = (query: string) =>
  query.split(',').some((all) =>
    [...all.matchAll(/\(([^)]+)\)/g)].every(([, one]) => {
      const range = /^(width|height) (<|>=) ([\d.]+)rem$/.exec(one!);
      if (range) return screenSize[range[1] === 'width' ? 'w' : 'h'] < 16 * Number(range[3]) === (range[2] === '<');
      const [name, value] = one!.split(': ');
      const feature = FEATURES[name!];
      if (!feature) throw new Error(`fake browser: unknown media feature ${name}`);
      return feature(value!);
    }),
  );
const media = new Set<() => void>();
const observers = new Set<() => void>();

const win = new Target();
/** Sends an event where the browser would: the window, down to `target`, and back up. */
export function send(target: FakeElement | null, type: string, init: Record<string, unknown> = {}) {
  const Event = type.startsWith('key') ? FakeKeyboardEvent : FakeEvent;
  const e = new Event(type, { ...init, target: target ?? doc.body });
  const path: Target[] = [];
  for (let n = e.target as FakeNode | null; n; n = n.parentNode) path.push(n);
  path.push(win);
  for (const t of [...path].reverse()) if (!e.cancelBubble) t.hear(e, true);
  for (const t of path) if (!e.cancelBubble) t.hear(e, false);
  return e;
}

/** The window's size, its pointer and the reader's wish for less motion; what listens hears of it. */
export function setScreen(to: { w?: number; h?: number; coarse?: boolean; reduce?: boolean }) {
  if (to.w) screenSize.w = to.w;
  if (to.h) screenSize.h = to.h;
  coarse = to.coarse ?? coarse;
  reduce = to.reduce ?? reduce;
  Object.assign(globalThis, { innerWidth: screenSize.w, innerHeight: screenSize.h });
  Object.assign(globalThis.screen, { width: screenSize.w, height: screenSize.h });
  for (const f of [...media]) f();
  win.hear(new FakeEvent('resize'), false);
  for (const f of [...observers]) f();
}

export const page = () => doc.body as FakeElement;

/** Puts the fake browser in place of the one Node has not got, before react-dom is imported. */
export function installBrowser() {
  const element = (tag: string) => (tag === 'img' ? new FakeImage() : new FakeElement(tag));
  const body = new FakeElement('body');
  const root = new FakeElement('html');
  Object.assign(doc, {
    createElement: element,
    createElementNS: (_: string, tag: string) => element(tag),
    createTextNode: text,
    createComment: (t: string) => Object.assign(new FakeNode(8, '#comment', doc), { nodeValue: t }),
    documentElement: root,
    body,
    activeElement: body,
    title: '',
    getAnimations: () => [],
    fonts: { load: () => Promise.resolve([]) },
    timeline: {
      get currentTime() {
        return performance.now();
      },
    },
    defaultView: globalThis,
  });
  doc.appendChild(root);
  root.appendChild(body);
  const globals: Record<string, unknown> = {
    window: globalThis,
    document: doc,
    addEventListener: win.addEventListener.bind(win),
    removeEventListener: win.removeEventListener.bind(win),
    devicePixelRatio: 1,
    screen: {},
    KeyboardEvent: FakeKeyboardEvent,
    HTMLIFrameElement: class {},
    Element: FakeElement,
    HTMLElement: FakeElement,
    Node: FakeNode,
    Image: FakeImage,
    visualViewport: viewport,
    localStorage: makeStorage(),
    fetch: fetchPicture,
    createImageBitmap,
    CSS: { escape: (s: string) => s, supports: () => false },
    getSelection: () => null,
    scrollY: 0,
    scrollTo: ({ top }: { top: number }) => void Object.assign(globalThis, { scrollY: top }),
    getComputedStyle: () => ({ position: 'relative', paddingTop: '0px', paddingBottom: '0px', overflowY: 'visible' }),
    history: { replaceState: (_: unknown, __: string, url: string) => (address = url), state: null },
    matchMedia: (query: string) => ({
      get matches() {
        return matches(query);
      },
      addEventListener: (_: string, f: () => void) => media.add(f),
      removeEventListener: (_: string, f: () => void) => media.delete(f),
    }),
    ResizeObserver: class {
      constructor(private readonly f: () => void) {}
      observe() {
        observers.add(this.f);
      }
      disconnect() {
        observers.delete(this.f);
      }
    },
    requestAnimationFrame: (f: (t: number) => void) => setTimeout(() => f(performance.now()), 16),
    cancelAnimationFrame: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  URL.createObjectURL = (blob) => `blob:${(blob as unknown as { url: string }).url}`;
  setScreen({});
}

/** A new, empty `localStorage`. */
export const makeStorage = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, String(v)),
    get length() {
      return kept.size;
    },
  };
};

let address = '';
/** The address the page last put in the bar. */
export const url = () => address;

type Uniforms = Record<string, { value: unknown }>;
type Drawn = { visible: boolean; children: Drawn[]; material?: { uniforms: Uniforms } };
/** Every renderer made, and what the last drawing of any of them had in it. */
export const renderers: { forceContextLoss(): void }[] = [];
let drawing: Drawn[] = [];
/** The addresses of the Pages' pictures in the curl's last drawing. Where it has none, what lies under the canvas shows. */
export const onCanvas = () =>
  drawing
    .flatMap((d) => (d.material ? [d] : d.children.filter((c) => c.visible)))
    .flatMap(({ material }) => {
      const { uTex, uHasTex, uFront, uBack, uHasBack } = material!.uniforms;
      return [uHasTex!.value ? uTex : null, uFront, uHasBack!.value ? uBack : null];
    })
    .flatMap((u) => (u?.value as { sourceTexture: { picture?: string } } | null)?.sourceTexture.picture ?? []);

/** `three` with a renderer that draws nothing, for `vi.mock('three', …)`. */
export const threeWithoutGpu = (three: Record<string, unknown>) => ({
  ...three,
  WebGLRenderer: class {
    lost = false;
    domElement = new FakeElement('canvas');
    capabilities = { maxTextureSize: 4096, getMaxAnisotropy: () => 16 };
    private ratio = 1;
    private size = [0, 0];
    constructor() {
      renderers.push(this);
    }
    getContext() {
      return {
        isContextLost: () => this.lost,
        createTexture: () => ({}),
        deleteTexture: noop,
        // the pixels come last; the bound texture is then the picture they were drawn from
        texImage2D: (...all: unknown[]) => Object.assign(this.bound, all.at(-1)),
        generateMipmap: noop,
        texParameteri: noop,
        getExtension: () => null,
      };
    }
    private bound = {};
    state = { bindTexture: (_: unknown, texture: object) => void (this.bound = texture), pixelStorei: noop };
    compileAsync() {
      return Promise.resolve();
    }
    getPixelRatio() {
      return this.ratio;
    }
    setPixelRatio(r: number) {
      this.ratio = r;
    }
    getSize(t: { set: (x: number, y: number) => unknown }) {
      return t.set(this.size[0]!, this.size[1]!);
    }
    setSize(w: number, h: number) {
      this.size = [w, h];
    }
    setScissorTest() {}
    setScissor() {}
    setClearColor() {}
    clearDepth() {}
    render(what: Drawn) {
      drawing.push(what);
    }
    clear() {
      drawing = [];
    }
    dispose() {}
    forceContextLoss() {
      this.lost = true;
    }
  },
});
