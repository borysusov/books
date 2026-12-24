// The page-turn viewer: three.js renderer, meshes, layout, on-demand loop and pointer input.
// Framework-free; the React wrapper is a thin host around it.
import {
  Color,
  DoubleSide,
  Mesh,
  NoToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Texture,
} from 'three';
import { DEFAULTS, type Params } from './config';
import { COVER_CORNERS, COVER_SPINE, coverWidth, fitPage } from './frame';
import { boardAngle } from './math';
import { TurnController, type Stage, type Turn, type VerticalDrag } from './gesture';
import { sheetFragment, sheetVertex, underFragment, underVertex } from './shaders';
import { PageTextures, raster, type PageSource } from './textures';
import { scrollsText } from './wheel';
import { detailAt, onZoom, touchAction, zoomed } from './zoom';

export type Rect = { x: number; y: number; w: number; h: number };

export type ViewerOptions = {
  /** The viewer fills this element; its size is the host's job. */
  container: HTMLElement;
  /** Live parameters: the host may mutate them and call update(key). */
  params?: Params;
  /** Rect of the (right-hand) Page inside the container, in CSS px, for an end card under it. */
  onLayout?(page: Rect): void;
  /** Number of Sheets turned changed: a Turn counts once committed (click, key, or a release that completes it), not when it lands; 0 = Cover showing, count = end reached; first called once the pages load. */
  onPageChange?(index: number): void;
  /**
   * A Sheet is in flight (true) or every Sheet lies flat again (false). While one is, the canvas is see-through
   * wherever no Sheet lies yet (the left of a Spread while the Cover Turns): a host picture under it must not show there.
   */
  onTurning?(turning: boolean): void;
  /** A vertical drag (the axis locks at the drag threshold). Without it a vertical drag does nothing. */
  onVerticalDrag?(drag: VerticalDrag): void;
};

const uniforms = () => ({
  uP0: { value: new Vector2(1e4, 0) },
  uN: { value: new Vector2(1, 0) },
  uR: { value: 0.1 },
  uSize: { value: new Vector2(1, 1) },
  uLift: { value: 0 },
  uStiff: { value: -1 },
  uShadow: { value: 0 },
  uShadowSigma: { value: 0 },
  uFlapShadow: { value: 0 },
  uFlapSigma: { value: 0 },
  uFront: { value: null as Texture | null },
  uBack: { value: null as Texture | null },
  uHasBack: { value: 0 },
  uBackWhite: { value: 0 },
  uBackShade: { value: 0 },
  uSelfShadow: { value: 0 },
  uHighlight: { value: 0 },
  uHlPos: { value: 0 },
  uHlWidth: { value: 0 },
  uTex: { value: null as Texture | null },
  uHasTex: { value: 0 },
  uActive: { value: 0 },
  uSeeThrough: { value: 0 },
  uBoard: { value: new Color() },
  uSpineColour: { value: new Color() },
  uSpineW: { value: 0 },
  uCorner: { value: new Vector2() },
  uRect: { value: new Vector3() },
  uCoverW: { value: 1 },
  uSpine: { value: 0 },
  uFrame: { value: 0 },
  uPageX: { value: 0 },
});
type U = ReturnType<typeof uniforms>;

const underMesh = () =>
  new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      vertexShader: underVertex,
      fragmentShader: underFragment,
      uniforms: uniforms(),
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }),
  );
// transparent: the Cover's rounded corners blend into what lies below
const sheetMesh = (geo: PlaneGeometry) =>
  new Mesh(
    geo,
    new ShaderMaterial({
      vertexShader: sheetVertex,
      fragmentShader: sheetFragment,
      uniforms: uniforms(),
      side: DoubleSide,
      transparent: true,
    }),
  );

// MSAA only below 2× pixels: there its resolve over the screen-sized canvas (#70) cost a drag ~30 % of its frame
// rate, while from 2× up the silhouette's steps are too fine to see (#159)
const antialias = (dprCap: number) => Math.min(window.devicePixelRatio || 1, dprCap) < 2;

function makeRenderer(aa: boolean): WebGLRenderer {
  const r = new WebGLRenderer({ alpha: true, antialias: aa, powerPreference: 'high-performance' });
  r.toneMapping = NoToneMapping;
  r.setClearColor(0x000000, 0);
  r.autoClear = false;
  return r;
}

/** Resolves once the GPU has done all `gl` was sent, without holding the page meanwhile, as `gl.finish()` would. */
function gpuDone(gl: WebGL2RenderingContext): Promise<void> {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return Promise.resolve(); // the context is lost
  gl.flush();
  return new Promise((done) => {
    const check = () => {
      if (!gl.isContextLost() && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED) {
        setTimeout(check, 10);
        return;
      }
      gl.deleteSync(sync);
      done();
    };
    check();
  });
}

/** A Book is never kept waiting for its shaders longer than this, ms: past it, the first draw waits for the GPU itself. */
const PRIME_CAP = 3000;
/** Each renderer's shader programs, compiled and drawn with once (`prime`). */
const primed = new WeakMap<WebGLRenderer, Promise<void>>();

/**
 * Makes one texture as a Page's is made, of a picture that has to be enlarged, and hands it to the GPU: the browser's
 * own drawing needs a GPU program for that too, built only once the texture is used.
 */
async function primeTexture(gl: WebGL2RenderingContext): Promise<void> {
  const from = document.createElement('canvas');
  from.width = from.height = 300; // a small canvas is not drawn on the GPU
  from.getContext('2d')?.fillRect(0, 0, 300, 300);
  const picture = await new Promise<Blob | null>((done) => from.toBlob(done, 'image/jpeg'));
  if (!picture) return;
  const url = URL.createObjectURL(picture);
  const bm = await raster(url, 400, 400, [0, 0, 400, 400]);
  URL.revokeObjectURL(url);
  if (!bm || gl.isContextLost()) return;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bm);
  gl.deleteTexture(tex);
  bm.close();
}

/**
 * Compiles the viewer's two shader programs on `r` and draws with them once; resolves when the GPU has done both. In a
 * new browser nothing is compiled yet, and the first draw with a program stops the page until it is (#384). Compiling
 * runs in parallel where the GPU driver can (KHR_parallel_shader_compile); the draw builds what the driver leaves
 * until a program is used. The viewer draws nothing before this resolves: the host's still image stays.
 */
function prime(r: WebGLRenderer): Promise<void> {
  const known = primed.get(r);
  if (known) return known;
  const scene = new Scene().add(underMesh(), sheetMesh(new PlaneGeometry(1, 1)));
  const camera = new PerspectiveCamera();
  camera.position.z = 1;
  let late = false; // past the cap a Book may be on this canvas, which the draw below would wipe
  const work = r
    .compileAsync(scene, camera)
    .then(() => {
      const gl = r.getContext() as WebGL2RenderingContext; // three.js makes no other
      if (late || gl.isContextLost()) return;
      // one pixel, cleared at once: the canvas stays see-through
      r.setScissorTest(true);
      r.setScissor(0, 0, 1, 1);
      r.render(scene, camera);
      r.clear();
      r.setScissorTest(false);
      // a phone's Pages are enlarged, a laptop's are not
      if (!(globalThis.devicePixelRatio > 2)) return gpuDone(gl);
      return primeTexture(gl)
        .catch(() => {})
        .then(() => {
          r.resetState(); // three.js did not see the texture bound
          return gpuDone(gl);
        });
    })
    .catch(() => {});
  let timer: ReturnType<typeof setTimeout>;
  const cap = new Promise<void>((done) => {
    timer = setTimeout(() => {
      late = true;
      done();
    }, PRIME_CAP);
  });
  const done = Promise.race([work, cap]).finally(() => clearTimeout(timer));
  primed.set(r, done);
  return done;
}

/** A renderer made ahead (`warmUp`), its shaders compiled; the next viewer takes it. */
let spare: { renderer: WebGLRenderer; aa: boolean } | undefined;
const release = (r: WebGLRenderer | undefined) => {
  r?.dispose();
  r?.forceContextLoss(); // the context now, not when collected: a page has only a few
};
const usable = (aa: boolean) => spare?.aa === aa && !spare.renderer.getContext().isContextLost();

/**
 * Makes the next viewer's WebGL renderer now and compiles its shaders, off the critical path: setting them up is a
 * long task (~35 ms on a laptop) that would otherwise come between a host's animation and the viewer's first frame
 * (the Opening's grow and the Cover Turn, #239). Call it while the page is idle; it keeps one. Resolves once that viewer
 * can draw without waiting for the GPU (`prime`).
 */
export function warmUp(dprCap = DEFAULTS.dprCap): Promise<void> {
  const aa = antialias(dprCap);
  if (usable(aa)) return prime(spare!.renderer);
  release(spare?.renderer);
  const r = makeRenderer(aa);
  spare = { renderer: r, aa };
  // and what the first Page texture and layout would do inside that animation: a GPU query that waits for the GPU
  // (~20 ms while a View Transition runs, #254), and the drawing buffer, as large as the screen (`layout`)
  r.capabilities.getMaxAnisotropy();
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
  r.setSize(window.innerWidth + 1, window.innerHeight + 1, false);
  return prime(r);
}

function takeRenderer(dprCap: number): WebGLRenderer {
  const aa = antialias(dprCap);
  const r = usable(aa) ? spare!.renderer : makeRenderer(aa);
  if (r !== spare?.renderer) release(spare?.renderer);
  spare = undefined;
  return r;
}

/** Params that change the layout or the textures, not just the shading. */
const LAYOUT_KEYS: (keyof Params)[] = ['layout', 'mesh', 'fov', 'dprCap'];

export class Viewer {
  private readonly params: Params;
  private readonly ctrl: TurnController;
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(25, 1, 0.1, 100);
  readonly textures: PageTextures;
  /** `boxW` × `boxH`: the part of the container the camera frames, the Page (or Spread) centred in it. */
  readonly view = {
    cssW: 0,
    cssH: 0,
    boxW: 1,
    boxH: 1,
    pageH: 1.333,
    dpr: 1,
    pagePx: [0, 0] as [number, number],
    board: 0,
    coverW: 1,
    corner: [0, 0] as [number, number],
    spine: 0,
    coverPx: [0, 0] as [number, number],
  };
  /**
   * A Page's width / height as the host knows it (the original image's). Without it, the loaded copy's, which is
   * rounded to whole px and can make `fitPage` round the Book a px apart from the host's own static image (#187).
   */
  private aspect: number | undefined;
  /** The Cover's width / height, the original image's: it keeps its own shape (`coverWidth`). Without it, the Board's outline. */
  private coverAspect: number | undefined;
  /** Sheets turned to open at once the Pages are in: `setPages`'s, or a later `goTo` while they load. */
  private openIndex = 0;
  /** setPages is loading the Pages: a `goTo` meanwhile moves where it opens. */
  private loading = false;
  /** The latest setPages call's number: only that call opens the Book, so an earlier one finishing changes nothing (#354). */
  private loadId = 0;
  private readonly opts: ViewerOptions;
  private readonly canvas: HTMLCanvasElement;
  private readonly stage: Stage;
  private readonly underScene = new Scene();
  private readonly underRight: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly underLeft: Mesh<PlaneGeometry, ShaderMaterial>;
  private sheetGeo = new PlaneGeometry(1, 1);
  /** The Cover's Sheet: the front Board, the Page and the Board's edge round it. */
  private coverGeo = new PlaneGeometry(1, 1);
  /** The Board's colour (`setBoard`). */
  private readonly boardColour = new Color('#6b645d');
  private spineBand: { colour: Color; width: number } | undefined;
  private readonly sheetPool: Mesh<PlaneGeometry, ShaderMaterial>[] = [];
  private readonly ro: ResizeObserver;
  private raf = 0;
  private lastT = 0;
  private lastIndex = -1;
  private turning = false;
  private readonly off: (() => void)[] = [];
  private disposed = false;
  /** setPages is making its first textures: a Page coming in later waits for its layout to be drawn. */
  private opening = false;
  /** Its shader programs are ready (`prime`): until then it draws nothing (#384). */
  private primed = false;
  /** How many times finer than at normal size the Book is drawn: more once a pinch zoom comes to rest (#440). */
  private detail = 1;
  private zoomTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(opts: ViewerOptions) {
    this.opts = opts;
    this.params = opts.params ?? { ...DEFAULTS };
    const c = opts.container;
    if (getComputedStyle(c).position === 'static') c.style.position = 'relative';
    // horizontal drags Turn Pages, vertical drags go to the host; two fingers are the browser's, to zoom (#440)
    c.style.touchAction = touchAction();
    c.style.userSelect = 'none';
    c.style.setProperty('-webkit-user-select', 'none');
    c.style.setProperty('-webkit-touch-callout', 'none');

    this.renderer = takeRenderer(this.params.dprCap);
    this.canvas = this.renderer.domElement;
    Object.assign(this.canvas.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      display: 'block',
      pointerEvents: 'none',
      zIndex: '1',
    });
    c.append(this.canvas);
    this.textures = new PageTextures(this.renderer);
    void prime(this.renderer).then(() => {
      this.primed = true;
      if (!this.opening && !this.disposed) this.draw();
    });

    const camera = this.camera;
    const view = this.view;
    this.stage = {
      layout: this.params.layout,
      pageH: this.view.pageH,
      nSheets: 0,
      project(cx, cy, h) {
        const r = c.getBoundingClientRect();
        const nx = ((cx - r.left) / view.boxW) * 2 - 1;
        const ny = 1 - ((cy - r.top) / view.boxH) * 2;
        const tan = Math.tan((camera.fov * Math.PI) / 360);
        const dist = camera.position.z - h;
        return { x: camera.position.x + nx * tan * camera.aspect * dist, y: camera.position.y + ny * tan * dist };
      },
    };
    this.ctrl = new TurnController(this.params, this.stage, opts.onVerticalDrag && ((d) => opts.onVerticalDrag?.(d)));

    this.underRight = underMesh();
    this.underLeft = underMesh();
    this.underScene.add(this.underRight, this.underLeft);

    this.listen();
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(c);
    // the canvas covers the screen: a new screen size moves it even when the container keeps its size
    const relayout = () => this.layout();
    window.addEventListener('resize', relayout);
    this.off.push(() => window.removeEventListener('resize', relayout));
    const zoom = () => {
      c.style.touchAction = touchAction();
      this.sharpen();
    };
    this.off.push(onZoom(zoom), () => clearTimeout(this.zoomTimer));
    if (zoomed()) zoom();
  }

  // ---------- public API ----------

  /** Load Page images in order (Cover first) and open at `index` Sheets turned. */
  async setPages(pages: PageSource[], index = 0): Promise<void> {
    // the Pages shown at `index` and those a Turn either way shows: the Cover and first Spread on an Opening, so the
    // Cover Turns without waiting for the rest (#241)
    const at = this.frontPage(index);
    const near = (i: number) => Math.abs(i - at) <= 2;
    const id = ++this.loadId;
    this.opening = true;
    this.loading = true;
    this.openIndex = index;
    // a later Page drawn as it comes in, not while the first textures are made one a frame
    await this.textures.load(
      pages,
      () => this.measure()?.pageLong ?? 0,
      near,
      () => this.opening || this.draw(),
    );
    if (id !== this.loadId) return; // a later setPages started meanwhile: it opens the Book (#354)
    this.loading = false;
    if (this.disposed) return; // closed while its Pages loaded: its WebGL context is gone (#210)
    this.ctrl.reset(this.sheetCount, Math.max(0, Math.min(this.openIndex, this.sheetCount)));
    if (!(await this.ahead(at - 1, at + 3)) || id !== this.loadId) return;
    await prime(this.renderer);
    if (this.disposed || id !== this.loadId) return;
    this.opening = false;
    this.layout();
    this.emitPage();
  }

  /** A Page's and the Cover's width / height, the original images': applied at the next layout. */
  setAspect(aspect: number | undefined, coverAspect: number | undefined): void {
    this.aspect = aspect;
    this.coverAspect = coverAspect;
  }

  /** Overrides of the params, and the layout: re-lays the Book out and opens it at the Cover (`update('layout')`). */
  setParams(params: Partial<Params> | undefined, layout: Params['layout']): void {
    Object.assign(this.params, params, { layout });
    this.update('layout');
  }

  /** Where a vertical drag goes; without one, vertical drags do nothing. */
  setVerticalDrag(handler: ((drag: VerticalDrag) => void) | undefined): void {
    this.ctrl.onVertical = handler;
  }

  /** Apply a changed parameter. */
  update(key?: keyof Params): void {
    if (key === 'layout') {
      this.stage.layout = this.params.layout;
      this.ctrl.reset(this.sheetCount, 0);
    }
    if (key && LAYOUT_KEYS.includes(key)) {
      this.textures.dispose();
      this.layout();
    }
    this.wake();
  }

  next(): void {
    this.ctrl.next();
    this.committed();
    this.wake();
  }

  prev(): void {
    this.ctrl.prev();
    this.committed();
    this.wake();
  }

  /** Jump to a position without animation; while the Pages load, where they open. */
  goTo(index: number): void {
    if (this.loading) {
      this.openIndex = index;
      return;
    }
    this.ctrl.reset(this.sheetCount, Math.max(0, Math.min(index, this.sheetCount)));
    this.reportTurning(); // a Sheet in flight is gone: all lie flat
    this.draw();
    this.emitPage();
  }

  get sheetCount(): number {
    return this.params.layout === 'spread' ? Math.ceil(this.textures.count / 2) : this.textures.count;
  }

  /**
   * The Board's colour, a CSS colour, and the band along the Cover's spine, which the Board takes at the spine as a
   * printed hardcover's spine cloth: its colour and its width as a share of the Cover's (#208).
   */
  setBoard(colour: string, spine?: { colour: string; width: number }): void {
    this.boardColour.set(colour);
    this.spineBand = spine ? { colour: new Color(spine.colour), width: spine.width } : undefined;
    this.draw();
  }

  /** Start the on-demand loop (it stops by itself when nothing moves). */
  wake(): void {
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /**
   * Pages `from` to `to` (not included): their textures drawn off the main thread, then uploaded one a frame while
   * no Turn moves. Made on it, or in one task, they would cost a host's animation (the Opening, which the viewer starts
   * under, #239, #254) or a Turn (#285) frames. False when the viewer closed meanwhile.
   */
  private async ahead(from: number, to: number): Promise<boolean> {
    const pages: number[] = [];
    for (let i = Math.max(0, from); i < Math.min(this.textures.count, to); i++) pages.push(i);
    await Promise.all(pages.map((i) => this.prepare(i)));
    if (this.disposed) {
      this.textures.dispose(); // the ones that came in after it closed
      return false;
    }
    for (const i of pages) {
      while (this.ctrl.animating && !this.disposed) await new Promise(requestAnimationFrame);
      if (this.disposed) return false;
      const t = this.tex(i);
      if (t) this.renderer.initTexture(t);
      await new Promise(requestAnimationFrame);
    }
    return !this.disposed;
  }

  /** Makes `tex(page)` off the main thread. */
  private prepare(page: number): Promise<void> {
    const [w, h] = page === 0 ? this.view.coverPx : this.view.pagePx;
    return this.textures.prepare(page, w, h, page === 0, this.view.dpr);
  }

  /** Texture of Page i at the current device-pixel size; the Cover (0) fills its Board. */
  tex(page: number): Texture | null {
    if (page < 0 || page >= this.textures.count) return null;
    const [w, h] = page === 0 ? this.view.coverPx : this.view.pagePx;
    return this.textures.get(page, w, h, page === 0, this.view.dpr);
  }

  /**
   * Draws the Book as fine as the zoom shows it, and as at first once back at normal size: not during the pinch or a
   * Turn, as it makes a new drawing buffer and new textures (#440).
   */
  private sharpen(): void {
    clearTimeout(this.zoomTimer);
    this.zoomTimer = setTimeout(() => {
      if (this.disposed) return;
      if (this.opening || this.ctrl.animating) return this.sharpen();
      const { w, h } = this.screen();
      const dpr = Math.min(window.devicePixelRatio || 1, this.params.dprCap);
      const scale = zoomed() ? window.visualViewport!.scale : 1;
      const detail = detailAt(scale, w, h, dpr, this.renderer.capabilities.maxTextureSize);
      // a little more or less zoom is not worth new textures
      if (detail === this.detail || (detail > 1 && Math.abs(detail / this.detail - 1) < 0.1)) return;
      this.detail = detail;
      this.layout();
      this.nearby();
    }, 200);
  }

  /** The canvas in CSS px: the screen and a px over. Some browsers count a zoomed window's size smaller than it is. */
  private screen(): { w: number; h: number } {
    const page = zoomed() ? document.documentElement : undefined;
    return {
      w: Math.max(window.innerWidth, page?.clientWidth ?? 0) + 1,
      h: Math.max(window.innerHeight, page?.clientHeight ?? 0) + 1,
    };
  }

  /** The Pages the next Turn either way shows are made ahead; zoomed in, their textures are too large to keep several. */
  private nearby(): void {
    const at = this.frontPage(this.ctrl.index);
    if (this.detail === 1) void this.ahead(at - 3, at + 3);
    else this.textures.keep((i) => Math.abs(i - at) <= 1);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro.disconnect();
    for (const f of this.off) f();
    this.textures.dispose();
    this.view.cssW = 0; // draw() is a no-op from now on, for an image upgrade that lands late
    this.sheetGeo.dispose();
    this.coverGeo.dispose();
    for (const m of [...this.sheetPool, this.underLeft, this.underRight]) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.reportTurning(false);
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // free the context now: React Strict Mode mounts twice
    this.canvas.remove();
  }

  // ---------- layout ----------

  /** The Page (or Spread) in the container, in CSS px (`fitPage`); null while the container has no size. */
  private measure() {
    const { width, height } = this.opts.container.getBoundingClientRect();
    if (width < 1 || height < 1) return null;
    const spread = this.params.layout === 'spread';
    return { spread, ...fitPage(this.aspect ?? this.textures.aspect, { w: width, h: height }, spread) };
  }

  layout(): void {
    const p = this.params;
    const m = this.measure();
    if (!m) return;
    const { w, h, x: ox, y: oy, spread, pageW: pageCssW, board } = m;
    // The camera frames the container with the Page (or Spread) centred in it; whole-px offsets keep the Page on the
    // pixel grid. The canvas covers the screen and shows its part of that view, so a lifted Sheet is drawn over
    // whatever is round the Book, up to the screen edges (#70); at rest everything outside the Page stays transparent.
    // The canvas starts a whole number of px up and left of the container, so it keeps the container's fraction of a
    // px and the Page lands on the same device pixels as in a container-sized canvas; the extra px covers that fraction.
    const bw = w + 2 * ox;
    const bh = h + 2 * oy;
    const rect = this.opts.container.getBoundingClientRect();
    const left = Math.ceil(rect.left);
    const top = Math.ceil(rect.top);
    const { w: screenW, h: screenH } = this.screen();
    Object.assign(this.canvas.style, {
      left: `${-left}px`,
      top: `${-top}px`,
      width: `${screenW}px`,
      height: `${screenH}px`,
    });
    const v = this.view;
    v.cssW = w;
    v.cssH = h;
    v.boxW = bw;
    v.boxH = bh;
    v.dpr = Math.min(window.devicePixelRatio || 1, p.dprCap) * this.detail;
    // only when they change: each call makes the canvas a new drawing buffer (~10 ms for a screen, #254)
    const size = this.renderer.getSize(new Vector2());
    if (this.renderer.getPixelRatio() !== v.dpr || size.x !== screenW || size.y !== screenH) {
      this.renderer.setPixelRatio(v.dpr);
      this.renderer.setSize(screenW, screenH, false);
    }
    const H = h / pageCssW;
    v.pagePx = [Math.round(pageCssW * v.dpr), Math.round(h * v.dpr)];
    const coverCssW = this.coverAspect ? coverWidth(h, board, this.coverAspect, pageCssW) : pageCssW + board;
    v.coverPx = [Math.round(coverCssW * v.dpr), Math.round((h + 2 * board) * v.dpr)];
    const B = board / pageCssW;
    const C = coverCssW / pageCssW;
    const changed =
      Math.abs(H - v.pageH) > 1e-9 ||
      Math.abs(B - v.board) > 1e-9 ||
      Math.abs(C - v.coverW) > 1e-9 ||
      this.sheetGeo.parameters.widthSegments !== Math.round(p.mesh);
    v.pageH = H;
    v.board = B;
    v.coverW = C;
    v.corner = [COVER_CORNERS[0] / pageCssW, COVER_CORNERS[1] / pageCssW];
    v.spine = COVER_SPINE / pageCssW;
    this.stage.pageH = H;
    this.stage.board = B;
    this.stage.coverW = C;
    this.stage.layout = p.layout;
    if (changed) this.rebuildGeometry();
    const cam = this.camera;
    cam.fov = p.fov;
    const dist = bh / pageCssW / 2 / Math.tan((p.fov * Math.PI) / 360);
    cam.position.set(spread ? 0 : 0.5, H / 2, dist);
    cam.near = dist * 0.05;
    cam.far = dist * 3;
    cam.setViewOffset(bw, bh, -left, -top, screenW, screenH); // sets the aspect and the projection
    this.opts.onLayout?.({ x: spread ? ox + pageCssW : ox, y: oy, w: pageCssW, h });
    this.draw();
    this.upgrade(m.pageLong);
  }

  /** Larger copies where the Book needs them; zoomed in, only of the Pages in sight. */
  private upgrade(pageLong: number): void {
    const at = this.frontPage(this.ctrl.index);
    const which = this.detail === 1 ? undefined : (i: number) => Math.abs(i - at) <= 1;
    void this.textures.upgrade(pageLong * this.detail, which).then((changed) => changed && this.draw());
  }

  private rebuildGeometry(): void {
    const { pageH: H, board: B, coverW: C } = this.view;
    const sx = Math.max(1, Math.round(this.params.mesh));
    const sy = Math.max(1, Math.round(this.params.mesh * H));
    this.sheetGeo.dispose();
    this.coverGeo.dispose();
    this.sheetGeo = new PlaneGeometry(1, H, sx, sy).translate(0.5, H / 2, 0);
    // the front Board: as tall as the Board's outline, its own shape across, from the spine (x = 0)
    this.coverGeo = new PlaneGeometry(C, H + 2 * B, sx, sy).translate(C / 2, H / 2, 0);
    for (const m of this.sheetPool) m.geometry = this.sheetGeo;
    // the Pages underneath lie in the Board, the left one mirrored: the Cover's back is as wide as the right Board (#207)
    for (const [m, dir] of [
      [this.underRight, 1],
      [this.underLeft, -1],
    ] as const) {
      m.geometry.dispose();
      m.geometry = new PlaneGeometry(1 + B, H + 2 * B).translate((dir * (1 + B)) / 2, H / 2, 0);
    }
  }

  // ---------- render ----------

  private frontPage(j: number): number {
    return this.params.layout === 'spread' ? 2 * j : j;
  }

  private backPage(j: number): number {
    return this.params.layout === 'spread' && 2 * j + 1 < this.textures.count ? 2 * j + 1 : -1;
  }

  private sheetMesh(i: number) {
    while (this.sheetPool.length <= i) {
      this.sheetPool.push(sheetMesh(this.sheetGeo));
    }
    return this.sheetPool[i]!;
  }

  /** `sheet`: the Sheet drawn, or -1 for the Pages underneath. */
  private applyShared(u: U, t: Turn | null, sheet = -1): void {
    const p = this.params;
    const { pageH: H, board: B, coverW: C, corner } = this.view;
    u.uSize.value.set(1, H);
    // the Board's outline with its rounded corners; the Cover's front its own, as on the Shelf (#198)
    const cover = sheet === 0;
    u.uRect.value.set(1 + B, -B, H + B);
    u.uCoverW.value = C;
    u.uCorner.value.set(cover ? corner[0] : 0, corner[1]); // the Board has no edge at the spine: square there
    u.uSpine.value = cover ? this.view.spine : 0;
    u.uBoard.value.copy(this.boardColour);
    u.uSpineColour.value.copy(this.spineBand?.colour ?? this.boardColour);
    u.uSpineW.value = (this.spineBand?.width ?? 0) * C; // page widths from the spine
    u.uShadow.value = p.shadow;
    u.uShadowSigma.value = p.shadowSigma;
    u.uFlapShadow.value = p.flapShadow;
    u.uFlapSigma.value = p.flapSigma;
    // the Cover Turns as a stiff board, and casts a board's shadow (#161)
    u.uStiff.value = t?.sheet === 0 && t.axis ? boardAngle(this.ctrl.turnedPart(t)) : -1;
    if (t?.axis) {
      u.uP0.value.set(t.axis.p0.x, t.axis.p0.y);
      u.uN.value.set(t.axis.n.x, t.axis.n.y);
      u.uR.value = t.axis.r;
      u.uLift.value = t.lift;
    } else {
      u.uP0.value.set(1e4, 0);
      u.uN.value.set(1, 0);
      u.uR.value = 0.1;
      u.uLift.value = 0;
    }
  }

  draw(): void {
    if (!this.view.cssW || !this.primed) return;
    const p = this.params;
    const turns = [...this.ctrl.turns].sort((a, b) => b.sheet - a.sheet);
    const { left, right } = this.ctrl.underSheets();
    const n = this.sheetCount;
    const topTurn = turns[0] ?? null; // highest Sheet: directly above the right-hand stack
    const bottomTurn = turns[turns.length - 1] ?? null;

    const ur = this.underRight.material.uniforms as unknown as U;
    this.applyShared(ur, topTurn);
    ur.uActive.value = topTurn?.axis ? 1 : 0;
    // the closed Cover is a Sheet at rest (drawn below, as it Turns), over the Page under it
    const closed = right === 0 && n > 0;
    const below = closed ? 1 : right;
    const rt = below < n ? this.tex(this.frontPage(below)) : null;
    ur.uTex.value = rt;
    ur.uHasTex.value = rt ? 1 : 0;
    ur.uFrame.value = n > 0 ? 1 : 0; // not before the Pages are in: the closed Book's Cover shows under the canvas
    ur.uPageX.value = 0;

    const ul = this.underLeft.material.uniforms as unknown as U;
    this.applyShared(ul, bottomTurn);
    ul.uActive.value = bottomTurn?.axis ? 1 : 0;
    // a left Sheet with no back Page (the last of an odd count) shows its front see-through, as in flight
    const seeThrough = left >= 0 && this.backPage(left) < 0;
    const lt =
      p.layout === 'spread' && left >= 0 ? this.tex(seeThrough ? this.frontPage(left) : this.backPage(left)) : null;
    this.underLeft.visible = p.layout === 'spread';
    ul.uTex.value = lt;
    ul.uHasTex.value = lt ? 1 : 0;
    ul.uSeeThrough.value = seeThrough ? 1 : 0;
    ul.uFrame.value = left >= 0 ? 1 : 0; // the Cover's back, once it is turned
    ul.uPageX.value = -1;
    ul.uBackWhite.value = p.backWhite;
    ul.uBackShade.value = p.backShade;

    const r = this.renderer;
    r.clear();
    r.render(this.underScene, this.camera);
    const sheets = [
      ...(closed ? [{ sheet: 0, t: null }] : []),
      ...this.ctrl.drawOrder().map((t) => ({ sheet: t.sheet, t })),
    ];
    sheets.forEach(({ sheet, t }, i) => {
      const m = this.sheetMesh(i);
      m.geometry = sheet === 0 ? this.coverGeo : this.sheetGeo;
      const u = m.material.uniforms as unknown as U;
      this.applyShared(u, t, sheet);
      u.uFront.value = this.tex(this.frontPage(sheet));
      const bp = this.backPage(sheet);
      u.uBack.value = bp >= 0 ? this.tex(bp) : null;
      u.uHasBack.value = bp >= 0 ? 1 : 0;
      u.uBackWhite.value = p.backWhite;
      u.uBackShade.value = p.backShade;
      u.uSelfShadow.value = p.selfShadow;
      u.uHighlight.value = p.highlight;
      u.uHlPos.value = p.hlPos;
      u.uHlWidth.value = p.hlWidth;
      r.clearDepth();
      r.render(m, this.camera);
    });
    this.reportTurning();
  }

  private reportTurning(now = this.ctrl.turns.length > 0): void {
    if (now === this.turning) return;
    this.turning = now;
    this.opts.onTurning?.(now);
  }

  // ---------- loop (on demand) ----------

  private frame(now: number): void {
    this.raf = 0;
    // real time, so slow frames do not play a Turn in slow motion (the spring substeps, any dt is stable);
    // capped for a frame after a hidden tab
    const dt = this.lastT ? Math.min((now - this.lastT) / 1000, 1) : 1 / 60;
    this.lastT = now;
    this.ctrl.tick(dt);
    this.draw();
    this.emitPage();
    if (this.ctrl.animating) this.wake();
    else this.lastT = 0;
  }

  /** A Turn counts when committed: report it now, not after the next frame draws (slow in software WebGL). Not
   *  before the first report, which waits for a drawn frame (#68). */
  private committed(): void {
    this.reportTurning(); // with the commit, before the next frame: the host hides its picture in the same render
    if (this.lastIndex >= 0) this.emitPage();
  }

  private emitPage(): void {
    const i = this.ctrl.index;
    if (i === this.lastIndex || !this.textures.count) return; // the first report comes once the pages are in
    this.lastIndex = i;
    this.opts.onPageChange?.(i);
    // the Pages the next Turn either way shows: a Turn that met them here would draw and upload them in its frames
    if (!this.opening) this.nearby();
    if (this.detail > 1) this.upgrade(this.measure()?.pageLong ?? 0);
  }

  // ---------- input ----------

  private listen(): void {
    const c = this.opts.container;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      c.addEventListener(type, fn);
      this.off.push(() => c.removeEventListener(type, fn));
    };
    on('pointerdown', (e) => {
      if (e.button !== 0) return;
      // zoomed in, a finger moves the view; a second finger is a pinch (`second`)
      if (e.pointerType === 'touch' && (zoomed() || !e.isPrimary)) return;
      // a press on a link, a button or editable text in the end slot is theirs: capturing it would retarget
      // the click to the container, and a tap would Turn back instead of placing the caret
      if ((e.target as Element).closest('a, button, [contenteditable]')) return;
      if (scrollsText(e.target)) return; // the finger scrolls it
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic or already released pointer */
      }
      this.ctrl.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.wake();
    });
    // a second finger, wherever it lands, starts a pinch: the Page falls back, and the first finger's moves are no Turn
    const second = (e: PointerEvent) => {
      const held = this.ctrl.pointer;
      if (!held || e.pointerType !== 'touch' || e.isPrimary || e.pointerId === held.id) return;
      this.ctrl.cancel(held.id);
      this.wake();
    };
    window.addEventListener('pointerdown', second);
    this.off.push(() => window.removeEventListener('pointerdown', second));
    on('pointermove', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      this.ctrl.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.wake();
    });
    on('pointerup', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      this.ctrl.up(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.committed();
      this.wake();
    });
    on('wheel', (e) => {
      if (zoomed()) return; // it moves the view
      const k = e.deltaMode === 1 ? 16 : 1; // lines → px
      if (this.ctrl.wheel(e.deltaX * k, e.deltaY * k, e.timeStamp)) {
        e.preventDefault(); // no browser back/forward swipe
        this.wake();
      }
    });
    on('pointercancel', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      this.ctrl.cancel(e.pointerId);
      this.wake();
    });
  }
}
