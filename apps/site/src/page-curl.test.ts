// PageCurl, the curl's React interface, as its hosts (the Book viewer, the lab viewer) use it: it takes and reports
// Pages shown (0 = the Cover, the page count = the End card), and an "open at" prop jumps it in place (#327).
// Here rather than in packages/page-curl, as react-dom is the site's. No browser in Node: a small fake DOM, Image and
// canvas stand in for the browser's, and a WebGL renderer as the viewer's own tests mock it.
import { createElement, act, createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// WebGL renderers made: one per viewer
const renderers = vi.hoisted(() => ({ made: 0 }));

vi.mock('three', async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  WebGLRenderer: class {
    lost = false;
    domElement = { style: {}, remove: () => {} };
    constructor() {
      renderers.made++;
    }
    getContext() {
      return { isContextLost: () => this.lost, fenceSync: () => null }; // null: nothing to wait for (#384)
    }
    setScissorTest() {}
    setScissor() {}
    compileAsync() {
      return Promise.resolve();
    }
    capabilities = { maxTextureSize: 4096, getMaxAnisotropy: () => 16 };
    ratio = 1;
    size = [0, 0];
    setClearColor() {}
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
    initTexture() {}
    clearDepth() {}
    render() {}
    clear() {}
    dispose() {}
    forceContextLoss() {
      this.lost = true;
    }
  },
}));

// ---------- a fake browser: just what react-dom and the viewer touch ----------

const noop = () => {};

class FakeNode {
  childNodes: FakeNode[] = [];
  parentNode: FakeNode | null = null;
  nodeValue: string | null = null;
  constructor(
    readonly nodeType: number,
    readonly nodeName: string,
    public ownerDocument: FakeNode | null,
  ) {}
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
  appendChild(c: FakeNode) {
    c.parentNode?.removeChild(c);
    this.childNodes.push(c);
    c.parentNode = this;
    return c;
  }
  append(...cs: FakeNode[]) {
    for (const c of cs)
      if (c instanceof FakeNode) this.appendChild(c);
      else this.childNodes.push(c); // the renderer's canvas, a plain object here
  }
  insertBefore(c: FakeNode, ref: FakeNode | null) {
    if (!ref) return this.appendChild(c);
    c.parentNode?.removeChild(c);
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, c);
    c.parentNode = this;
    return c;
  }
  removeChild(c: FakeNode) {
    this.childNodes = this.childNodes.filter((x) => x !== c);
    c.parentNode = null;
    return c;
  }
  remove() {
    this.parentNode?.removeChild(this);
  }
  set textContent(t: string) {
    this.childNodes = [];
    if (t) this.appendChild(makeText(t));
  }
  get textContent(): string {
    return this.nodeValue ?? this.childNodes.map((c) => c.textContent).join('');
  }
  addEventListener() {}
  removeEventListener() {}
}

const style = () => ({ setProperty: noop, removeProperty: noop, getPropertyValue: () => '' });

class FakeElement extends FakeNode {
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  style: Record<string, unknown> = style();
  attrs = new Map<string, string>();
  width = 0;
  height = 0;
  constructor(tag: string, doc: FakeNode) {
    super(1, tag.toUpperCase(), doc);
  }
  get tagName() {
    return this.nodeName;
  }
  setAttribute(k: string, v: string) {
    this.attrs.set(k, String(v));
  }
  removeAttribute(k: string) {
    this.attrs.delete(k);
  }
  getAttribute(k: string) {
    return this.attrs.get(k) ?? null;
  }
  hasAttribute(k: string) {
    return this.attrs.has(k);
  }
  getBoundingClientRect() {
    return { width: 800, height: 500, left: 0, top: 0, right: 800, bottom: 500, x: 0, y: 0 };
  }
  getContext() {
    return { fillRect: noop, drawImage: noop, clearRect: noop };
  }
  setPointerCapture() {}
  releasePointerCapture() {}
}

const doc = new FakeNode(9, '#document', null) as FakeNode & Record<string, unknown>;
const makeText = (t: string) => {
  const n = new FakeNode(3, '#text', doc);
  n.nodeValue = t;
  return n;
};
const body = new FakeElement('body', doc);
Object.assign(doc, {
  createElement: (tag: string) => new FakeElement(tag, doc),
  createElementNS: (_ns: string, tag: string) => new FakeElement(tag, doc),
  createTextNode: makeText,
  createComment: (t: string) => Object.assign(new FakeNode(8, '#comment', doc), { nodeValue: t }),
  documentElement: new FakeElement('html', doc),
  body,
  activeElement: body,
});
doc.appendChild(body);

let images = 0; // Page images the curl asked the browser for

vi.stubGlobal('document', doc);
vi.stubGlobal('window', {
  document: doc,
  devicePixelRatio: 1,
  innerWidth: 800,
  innerHeight: 500,
  addEventListener: noop,
  removeEventListener: noop,
  getSelection: () => null,
  HTMLIFrameElement: class {},
});
doc.defaultView = globalThis.window;
vi.stubGlobal('screen', { width: 800, height: 500 });
vi.stubGlobal('HTMLIFrameElement', class {});
vi.stubGlobal('getComputedStyle', () => ({ position: 'relative' }));
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
);
vi.stubGlobal(
  'Image',
  class {
    src = '';
    decoding = '';
    fetchPriority = '';
    naturalWidth = 600;
    naturalHeight = 800;
    constructor() {
      images++;
    }
    decode() {
      return Promise.resolve();
    }
  },
);
vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => setTimeout(() => f(performance.now()), 0));
vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { createRoot } = await import('react-dom/client');
const { PageCurl } = await import('@books/page-curl/react');
type Handle = import('@books/page-curl/react').PageCurlHandle;

// ---------- the tests ----------

const book = (n: number) => Array.from({ length: n }, (_, i) => `/page-${i}.webp`);

let root: ReturnType<typeof createRoot>;
let host: FakeElement;
beforeEach(() => {
  host = new FakeElement('div', doc);
  body.appendChild(host);
  root = createRoot(host as unknown as HTMLElement);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

/** Renders the curl, as a host does, with `props` over a Spread of `pages` Pages. */
const show = (props: Record<string, unknown>) => act(async () => root.render(createElement(PageCurl, props as never)));

const last = (f: ReturnType<typeof vi.fn>) => f.mock.calls.at(-1)?.[0];

describe('PageCurl speaks in Pages shown (#327)', () => {
  it('opens at a number of Pages shown and reports Pages shown, the End card counting as the page count', async () => {
    const pages = book(9); // a Spread: 0, 2, 4, 6, 8 and the End card at 9
    const onPageChange = vi.fn();

    await show({ pages, layout: 'spread', openAt: 9, onPageChange });

    // the End card: 9 Pages shown, not the 5 Sheets turned
    await vi.waitFor(() => expect(onPageChange).toHaveBeenCalled());
    expect(last(onPageChange)).toBe(9);
  });

  it('reports a Turn in Pages shown', async () => {
    const pages = book(9);
    const onPageChange = vi.fn();
    const ref = createRef<Handle>();

    await show({ pages, layout: 'spread', openAt: 4, onPageChange, ref });
    await vi.waitFor(() => expect(onPageChange).toHaveBeenCalled());
    expect(last(onPageChange)).toBe(4);

    await act(async () => ref.current!.next());
    expect(last(onPageChange)).toBe(6); // the next Spread: 6 Pages shown, not 3 Sheets turned

    await act(async () => ref.current!.prev());
    expect(last(onPageChange)).toBe(4);
  });
});

describe('PageCurl: a jump in place when "open at" changes (#327)', () => {
  it('jumps to the new Pages shown with no remount, no reload and no animation', async () => {
    const pages = book(9);
    const onPageChange = vi.fn();
    const onTurning = vi.fn();
    const ref = createRef<Handle>();
    const props = { pages, layout: 'spread', onPageChange, onTurning, ref };

    await show({ ...props, openAt: 0 });
    await vi.waitFor(() => expect(onPageChange).toHaveBeenCalled());
    expect(last(onPageChange)).toBe(0);
    const made = renderers.made;
    const loaded = images;
    const canvas = host.firstChild?.firstChild; // the viewer's
    onTurning.mockClear();

    await show({ ...props, openAt: 4 }); // the same props but "open at"

    expect(renderers.made).toBe(made); // no new viewer
    expect(images).toBe(loaded); // the Pages are not loaded again
    expect(canvas).toBeTruthy();
    expect(host.firstChild?.firstChild).toBe(canvas); // the same canvas in the same box
    expect(onTurning).not.toHaveBeenCalledWith(true); // no Sheet moved: it jumped

    // it stands at 4 Pages shown: the next Turn shows 6
    await act(async () => ref.current!.next());
    expect(last(onPageChange)).toBe(6);
  });
});
