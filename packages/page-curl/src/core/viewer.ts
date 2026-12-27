// The page-turn viewer: three.js renderer, meshes, layout, on-demand loop and pointer input.
// Framework-free; the React wrapper is a thin host around it.
import {
  AddEquation,
  Color,
  CustomBlending,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NormalBlending,
  NoToneMapping,
  OneFactor,
  PerspectiveCamera,
  PlaneGeometry,
  RGFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  WebGLRenderer,
  ZeroFactor,
  type Texture,
} from 'three';
import { DEFAULTS, ONE_PAGE, type Params } from './config';
import { fadeOf, type Strip } from './crop';
import {
  bookPlaces,
  COVER_CORNERS,
  COVER_SPINE,
  fullPlaces,
  zoomAt,
  type Box,
  type Closed,
  type Rect,
  type Zoom,
} from './frame';
import { edgeImage, linenTile, toneBytes } from './look';
import { boardAngle } from './math';
import { isSettled, stepSpring, type Spring } from './spring';
import { TurnController, type Stage, type Turn, type VerticalDrag } from './gesture';
import { sheetFragment, sheetVertex, underFragment, underVertex } from './shaders';
import { PageTextures, raster, type PageSource, type TextureSize } from './textures';
import { scrollsText, swipeAxis, turnSwipe } from './wheel';
import { detailAt, onZoom, touchAction, zoomed } from './zoom';

export type EndPose = { transform: string; hidden: boolean };

/** The band printed on the Back cover: its width, a share of the Back cover's, and its side; `right` is the spine's. */
export type BackBand = { width: number; side: 'left' | 'right' };

/**
 * A Book whose Pages fill the container edge to edge, with no Board, no Cover and no Back cover (a phone's, crop.ts): the
 * first image of `setPages` stands for the Cover and is never shown.
 */
export type Full = {
  /** Where image `i`'s picture lies on a Page `size` large, CSS px; it may reach past the Page, or leave some of it to strips. */
  place(i: number, size: { w: number; h: number }): Rect;
  /** The strips where that leaves the Page bare, over the picture (`stripsAt`). */
  strips(i: number, size: { w: number; h: number }): Strip[];
};

export type ViewerOptions = {
  /** The viewer fills this element; its size is the host's job. */
  container: HTMLElement;
  /** Live parameters: the host may mutate them and call update(key). */
  params?: Params;
  /**
   * The part of the screen a closed Book fills (`Box`'s `room`), measured from the top left corner of the container it is
   * given; asked at every layout. Without it a closed Book keeps the open one's size.
   */
  room?(container: HTMLElement): Rect | undefined;
  /** Rect of the (right-hand) Page inside the container, in CSS px, for an end card under it. */
  onLayout?(page: Rect): void;
  /**
   * How the end card lies: on the back Board, it Turns with it (#425). `transform`: the CSS transform, about its left top
   * corner, that puts it where the canvas draws the Board's inside, '' lying flat; `hidden`: the Board shows its back.
   */
  onEndMove?(end: EndPose): void;
  /** Number of Sheets turned changed: a Turn counts once committed (click, key, or a release that completes it), not when it lands; 0 = Cover showing, count = end reached; first called once the pages load. */
  onPageChange?(index: number): void;
  /**
   * A Sheet is in flight or a closed Book grows (`setStill`) (true), or all lies still again (false). While one is, the canvas is see-through
   * wherever no Sheet lies yet (the left of a Spread while the Cover Turns): a host picture under it must not show there.
   */
  onTurning?(turning: boolean): void;
  /** A vertical drag (the axis locks at the drag threshold). Without it a vertical drag does nothing. */
  onVerticalDrag?(drag: VerticalDrag): void;
  /** A drag takes hold of a Page: the Visitor pulls it. */
  onPull?(): void;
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
  uBoardShadow: { value: 0 },
  uFlapShadow: { value: 0 },
  uFlapSigma: { value: 0 },
  uFront: { value: null as Texture | null },
  uBack: { value: null as Texture | null },
  uHasBack: { value: 0 },
  uPaper: { value: new Vector3(1, 1, 1) },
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
  uInsideW: { value: 1 },
  uBackSpineW: { value: 0 },
  uBackLeft: { value: 0 },
  uBackBoard: { value: 0 },
  uPx: { value: 1 },
  uEdge: { value: null as Texture | null },
  uLinen: { value: null as Texture | null },
  uSpine: { value: 0 },
  uFrame: { value: 0 },
  uPageX: { value: 0 },
  uFade: { value: 1 },
});
type U = ReturnType<typeof uniforms>;

/** The look's pictures as texture bytes, by density. */
const lookBytes = new Map<number, Record<'edge' | 'linen', { size: number; bytes: Uint8Array }>>();
/** The screen's density, 1 to 3 as the CSS images' (globals.css). */
const lookScale = () => Math.min(Math.max(Math.ceil(globalThis.devicePixelRatio || 1), 1), 3);
function drawLook(scale: number) {
  const known = lookBytes.get(scale);
  if (known) return known;
  const packed = ({ size, tones }: { size: number; tones: Float32Array }) => {
    const bytes = new Uint8Array(2 * tones.length);
    tones.forEach((tone, i) => bytes.set(toneBytes(tone), 2 * i));
    return { size, bytes };
  };
  const made = { edge: packed(edgeImage(scale)), linen: packed(linenTile(scale)) };
  lookBytes.set(scale, made);
  return made;
}
// as this code comes in, not in `prime`: a first visit's tap may be waiting for that, and goes on in the middle of it
// when it takes long (the Shelf's `HOLD`), where the Opening then stops (#423)
if (typeof window !== 'undefined') drawLook(lookScale());

type LookTextures = { scale: number; edge: DataTexture; linen: DataTexture };
/** Each renderer's pictures of the look (`lookTextures`): made as its shaders are, not at a Book's first draw. */
const looks = new WeakMap<WebGLRenderer, LookTextures>();
function toneTexture({ size, bytes }: { size: number; bytes: Uint8Array }): DataTexture {
  const t = new DataTexture(bytes, size, size, RGFormat);
  t.magFilter = t.minFilter = LinearFilter; // no mip levels: the edge is only ever drawn at about its own size
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
/** The Board's raised edge and the spine band's linen at the screen's density, so they land as the CSS's do. */
function lookTextures(r: WebGLRenderer): LookTextures {
  const scale = lookScale();
  const known = looks.get(r);
  if (known?.scale === scale) return known;
  known?.edge.dispose(); // the page was zoomed, or moved to another screen
  known?.linen.dispose();
  const drawn = drawLook(scale);
  const linen = toneTexture(drawn.linen);
  linen.wrapS = linen.wrapT = RepeatWrapping;
  // the Cover Turns on edge: its threads get closer than the screen's px, and would flicker
  linen.minFilter = LinearMipmapLinearFilter;
  linen.generateMipmaps = true;
  linen.anisotropy = 8;
  const made = { scale, edge: toneTexture(drawn.edge), linen };
  looks.set(r, made);
  return made;
}
function setLook(u: U, r: WebGLRenderer): void {
  const { edge, linen } = lookTextures(r);
  u.uEdge.value = edge;
  u.uLinen.value = linen;
}

/**
 * three.js skips a mesh whose flat shape is off the screen, but the shader Turns a Sheet to the other side of the
 * spine: a phone's camera on a wide Book's Back cover saw no Board there (#426).
 */
const alwaysDrawn = <M extends Mesh>(m: M): M => {
  m.frustumCulled = false;
  return m;
};

const underMesh = () =>
  alwaysDrawn(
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
    ),
  );
// transparent: the Cover's rounded corners blend into what lies below
const sheetMesh = (geo: PlaneGeometry) =>
  alwaysDrawn(
    new Mesh(
      geo,
      new ShaderMaterial({
        vertexShader: sheetVertex,
        fragmentShader: sheetFragment,
        uniforms: uniforms(),
        side: DoubleSide,
        transparent: true,
        // what `CustomBlending` does (`draw`): the Sheet in place of what is under it, not over it
        blendEquation: AddEquation,
        blendSrc: SrcAlphaFactor,
        blendDst: ZeroFactor,
        blendSrcAlpha: OneFactor,
        blendDstAlpha: ZeroFactor,
      }),
    ),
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
 * Makes one texture as a phone's Page is made, of a picture that has to be enlarged with a strip over it (crop.ts), and
 * hands it to the GPU: the browser's own drawing needs GPU programs for those too, built only once the texture is used.
 */
async function primeTexture(gl: WebGL2RenderingContext): Promise<void> {
  const from = document.createElement('canvas');
  from.width = from.height = 300; // a small canvas is not drawn on the GPU
  from.getContext('2d')?.fillRect(0, 0, 300, 300);
  const picture = await new Promise<Blob | null>((done) => from.toBlob(done, 'image/jpeg'));
  if (!picture) return;
  const url = URL.createObjectURL(picture);
  const stops = fadeOf({ colour: '#ffffff', solid: 0.5 });
  const bm = await raster(url, 400, 400, [0, 0, 400, 400], [{ r: [0, 0, 400, 80], line: [0, 0, 0, 80], stops }]);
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
  const meshes = [underMesh(), sheetMesh(new PlaneGeometry(1, 1))];
  for (const m of meshes) setLook(m.material.uniforms as unknown as U, r);
  const scene = new Scene().add(...meshes);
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
 * can draw without waiting for the GPU (`prime`). `height`: the canvas's, where a phone's Page reaches past the window.
 */
export function warmUp(dprCap = DEFAULTS.dprCap, height = window.innerHeight): Promise<void> {
  const aa = antialias(dprCap);
  if (usable(aa)) return prime(spare!.renderer);
  release(spare?.renderer);
  const r = makeRenderer(aa);
  spare = { renderer: r, aa };
  // and what the first Page texture and layout would do inside that animation: a GPU query that waits for the GPU
  // (~20 ms while a View Transition runs, #254), and the drawing buffer, as large as the screen (`layout`)
  r.capabilities.getMaxAnisotropy();
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
  r.setSize(window.innerWidth + 1, height + 1, false);
  return prime(r);
}

function takeRenderer(dprCap: number): WebGLRenderer {
  const aa = antialias(dprCap);
  const r = usable(aa) ? spare!.renderer : makeRenderer(aa);
  if (r !== spare?.renderer) release(spare?.renderer);
  spare = undefined;
  return r;
}

/** A closed Cover is drawn from at most so many texture px per CSS px: its copy has no more (`pickVariant`), and a phone's memory is small. */
const COVER_DPR = 2;
/** The hint that a Page can be pulled (`lift`): its corner is up for so long, seconds, so about 1.5 s with its way down. */
const HINT_UP = 0.95;
const GROWN = { x: 1, y: 0 };
/** The back Board waits this long for its pictures (`boardReady`), ms: one that never comes in must not lock the Book. */
const BOARD_CAP = 3000;
/** A Page's picture that failed to load is asked for again after so many seconds, one after another (#450). */
const AGAIN = [1, 2, 4, 8, 15, 30, 60];

/** What on the End card takes its own presses. */
const CONTROLS = 'a, button, [contenteditable]';

/** Params that change the layout or the textures, not just the shading. */
const LAYOUT_KEYS: (keyof Params)[] = ['layout', 'mesh', 'fov', 'dprCap'];

export class Viewer {
  private readonly params: Params;
  /** The params as the Viewer was made with them: what a setting no longer overridden goes back to. */
  private readonly own: Params;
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
    px: 1,
    coverPx: [0, 0] as [number, number],
    backW: 1,
    backPx: [0, 0] as [number, number],
  };
  /** Where the Book lies open and closed (`layout`), and how the camera is zoomed for how far it is closed now (#426). */
  private places: ReturnType<typeof bookPlaces> | undefined;
  private zoom: Zoom = { sx: 1, sy: 1, x: 0, y: 0 };
  private aimed = '';
  /** The canvas's place and size, px: the camera's window (`aim`). */
  private window = { left: 0, top: 0, w: 1, h: 1 };
  /** How far a closed Book has grown from the open one's size, 0 to 1, on its spring (`setStill`). */
  private readonly grow: Spring = { x: { x: 1, y: 0 }, v: { x: 0, y: 0 } };
  private growing = false;
  /** A closed Book reaches past the container: this takes the presses on it there. */
  private readonly press: HTMLElement | undefined;
  private pressed = '';
  /**
   * A Page's width / height as the host knows it (the original image's). Without it, the loaded copy's, which is
   * rounded to whole px and can make `fitPage` round the Book a px apart from the host's own static image (#187).
   */
  private aspect: number | undefined;
  /** The Cover's width / height, the original image's: it keeps its own shape (`coverWidth`). Without it, the Board's outline. */
  private coverAspect: number | undefined;
  /** The Back cover's, by the same rule. */
  private backAspect: number | undefined;
  /** The Book has a back Board, its last Sheet: the Back cover's image is the last of `textures` (#425). */
  private hasBack = false;
  /** The Page on the back of a Spread Book's last Sheet, where no Page of its own lies: the endpaper's left half (#459). */
  private lastBack: number | undefined;
  /** The Pages fill the container (`setFull`). */
  private full: Full | undefined;
  private endPose: EndPose = { transform: '', hidden: false };
  /** Sheets turned to open at once the Pages are in: `setPages`'s, or a later `goTo` while they load. */
  private openIndex = 0;
  /** setPages is loading the Pages: a `goTo` meanwhile moves where it opens. */
  private loading = false;
  /** The latest setPages call's number: only that call opens the Book, so an earlier one finishing changes nothing (#354). */
  private loadId = 0;
  /** The end card is drawn as it will stay (`setEndReady`). */
  private endReady = true;
  /** A Turn of the back Board asked for before its pictures were in: made once they are. */
  private waiting: { dir: 1 | -1; timer: ReturnType<typeof setTimeout> } | undefined;
  private readonly opts: ViewerOptions;
  private readonly canvas: HTMLCanvasElement;
  private readonly stage: Stage;
  private readonly underScene = new Scene();
  private readonly underRight: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly underLeft: Mesh<PlaneGeometry, ShaderMaterial>;
  private sheetGeo = new PlaneGeometry(1, 1);
  /** The Cover's Sheet: the front Board, the Page and the Board's edge round it. */
  private coverGeo = new PlaneGeometry(1, 1);
  /** The back Board's: its inside, the Board round the End card, and its back, the Back cover. */
  private backGeo = { inside: new PlaneGeometry(1, 1), back: new PlaneGeometry(1, 1) };
  /** The Board's colour, the Cover's, and its right half's, the Back cover's (`setBoard`). */
  private readonly boardColour = new Color('#6b645d');
  private readonly rightColour = new Color('#6b645d');
  private backBand: BackBand | undefined;
  private spineBand: { colour: Color; width: number } | undefined;
  private readonly sheetPool: Mesh<PlaneGeometry, ShaderMaterial>[] = [];
  private readonly ro: ResizeObserver;
  private raf = 0;
  private lastT = 0;
  private lastIndex = -1;
  private turning = false;
  private lifted = false;
  private readonly off: (() => void)[] = [];
  private disposed = false;
  /** setPages is making its first textures: a Page coming in later waits for its layout to be drawn. */
  private opening = false;
  /** Its shader programs are ready (`prime`): until then it draws nothing (#384). */
  private primed = false;
  /** How many times finer than at normal size the Book is drawn: more once a pinch zoom comes to rest (#440). */
  private detail = 1;
  private zoomTimer: ReturnType<typeof setTimeout> | undefined;
  /** The host moves something over the Book (`setPaused`). */
  private paused = false;
  /** The wait before failed pictures are asked for again, and how often they were. */
  private againTimer: ReturnType<typeof setTimeout> | undefined;
  private agains = 0;

  constructor(opts: ViewerOptions) {
    this.opts = opts;
    this.params = opts.params ?? { ...DEFAULTS };
    this.own = { ...this.params };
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
    if (opts.room) {
      this.press = document.createElement('div');
      Object.assign(this.press.style, { position: 'absolute', zIndex: '0', display: 'none' });
      c.append(this.press);
    }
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
      project: (cx, cy, h, closed) => {
        const r = c.getBoundingClientRect();
        const z = closed ? this.zoomFor(closed) : this.zoom;
        const nx = ((cx - r.left - z.x) / z.sx / view.boxW) * 2 - 1;
        const ny = 1 - ((cy - r.top - z.y) / z.sy / view.boxH) * 2;
        const tan = Math.tan((camera.fov * Math.PI) / 360);
        const dist = camera.position.z - h;
        return { x: camera.position.x + nx * tan * camera.aspect * dist, y: camera.position.y + ny * tan * dist };
      },
    };
    this.ctrl = new TurnController(this.params, this.stage, opts.onVerticalDrag && ((d) => opts.onVerticalDrag?.(d)));

    this.ctrl.swipe = turnSwipe;
    this.ctrl.mayTurn = (sheet, dir, press) => {
      this.stopWaiting(); // for a newer wish, and at a press: a Switch may come of it
      if (this.readyFor(sheet, dir)) return true;
      if (!press) this.waiting = { dir, timer: setTimeout(() => this.turnWaiting(), BOARD_CAP) };
      return false;
    };
    this.ctrl.mayLift = (sheet) => this.mayLift(sheet);
    this.ctrl.onPull = () => opts.onPull?.();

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
    const online = () => {
      this.askAnew(0);
    };
    window.addEventListener('online', online);
    this.off.push(() => {
      window.removeEventListener('online', online);
      this.stopAgain();
    });
    const zoom = () => {
      c.style.touchAction = touchAction();
      if (zoomed()) this.hover(null);
      this.sharpen();
    };
    this.off.push(onZoom(zoom), () => clearTimeout(this.zoomTimer));
    if (zoomed()) zoom();
  }

  // ---------- public API ----------

  /**
   * Load Page images in order (Cover first) and open at `index` Sheets turned. `back`: the Back cover, which the Book
   * closes on after the end card; it loads after the Pages. `lastBack`: the Page that the last Sheet of a Spread Book has
   * on its back when the Pages leave that empty; without it the back shows the last Page through the paper. `blurs`: a tiny
   * copy of each Page, and of the Back cover after them, which stands in while its picture is not in, or failed (#450).
   */
  async setPages(
    pages: PageSource[],
    index = 0,
    back?: PageSource,
    lastBack?: number,
    blurs?: string[],
  ): Promise<void> {
    this.hasBack = this.stage.back = !!back;
    this.lastBack = lastBack;
    // the Pages shown at `index` and those a Turn either way shows: the Cover and first Spread on an Opening, so the
    // Cover Turns without waiting for the rest (#241)
    const at = this.imageAt(index, pages.length);
    const near = (i: number) => Math.abs(i - at) <= 2 || (i === lastBack && at + 2 >= pages.length);
    const id = ++this.loadId;
    this.opening = true;
    this.loading = true;
    this.openIndex = index;
    this.stopAgain();
    try {
      // a later Page drawn as it comes in, not while the first textures are made one a frame
      await this.textures.load(
        back ? [...pages, back] : pages,
        this.longs(),
        near,
        (i) => {
          if (this.opening) return;
          this.draw();
          this.again();
          // after a quick way there, a Page near the one shown may come in only now (`nearby` found nothing to make): made
          // ready for the next Turn, or the Back cover would not open while the Page under it is missing (#456)
          const at = this.imageAt(this.ctrl.index);
          if (this.detail === 1 && ((i >= at - 3 && i < at + 3) || (i === this.pageCount && at >= i - 3)))
            void this.ahead(i, i + 1);
        },
        (i) => i === pages.length,
        blurs,
      );
      if (id !== this.loadId) return; // a later setPages started meanwhile: it opens the Book (#354)
      this.loading = false;
      if (this.disposed) return; // closed while its Pages loaded: its WebGL context is gone (#210)
      this.ctrl.reset(this.sheetCount, this.within(this.openIndex));
      if (!(await this.ahead(at - 1, at + 3, at)) || id !== this.loadId) return;
      await prime(this.renderer);
      if (this.disposed || id !== this.loadId) return;
      this.opening = false;
      this.layout();
      this.emitPage();
    } catch (e) {
      // the Book is not stuck half opened, unless a later setPages is opening it (#376)
      if (id === this.loadId) this.loading = this.opening = false;
      throw e;
    }
  }

  /** The Pages fill the container, each laid as `full` says; undefined: a Book in its Board. Before `setPages`. */
  setFull(full: Full | undefined): void {
    this.full = full;
    this.stage.first = full ? 1 : 0;
    this.textures.placing =
      full &&
      ((i) => {
        const fit = this.measure()?.places.fit;
        const size = { w: fit?.pageW ?? 1, h: fit?.h ?? 1 };
        const share = ({ x, y, w, h }: Rect) =>
          [x / size.w, y / size.h, w / size.w, h / size.h] as [number, number, number, number];
        const at = full.place(i, size);
        const strips = full.strips(i, size).map((strip) => {
          const r = share(strip.r);
          const [x, y, w, h] = r;
          const line = {
            right: [x, y, x + w, y],
            left: [x + w, y, x, y],
            bottom: [x, y, x, y + h],
            top: [x, y + h, x, y],
          };
          return { r, line: line[strip.to] as [number, number, number, number], stops: fadeOf(strip) };
        });
        return { r: share(at), strips };
      });
  }

  /** `index` Sheets turned, or the nearest a Visitor can turn to. */
  private within(index: number): number {
    return Math.max(this.ctrl.least, Math.min(index, this.sheetCount));
  }

  /** A Page's, the Cover's and the Back cover's width / height, the original images': applied at the next layout. */
  setAspect(aspect: number | undefined, coverAspect: number | undefined, backAspect?: number): void {
    this.aspect = aspect;
    this.coverAspect = coverAspect;
    this.backAspect = backAspect;
  }

  /** Overrides of the params, those not given back at their own values, and the layout: re-lays the Book out and opens it at the Cover (`update('layout')`). */
  setParams(params: Partial<Params> | undefined, layout: Params['layout']): void {
    Object.assign(this.params, this.own, params, { layout });
    this.update('layout');
  }

  /**
   * A host's own picture stands in for the Book, closed at the open one's size (the Switch's cube): while it does, a Book
   * that is growing waits, and one that comes with it (`from` 0) starts at that size. Then it grows to its place (#426).
   */
  setStill(still: boolean, from?: number): void {
    if (from !== undefined) this.grow.x.x = from;
    this.grow.v.x = 0;
    const { front, back } = this.ctrl.closed();
    // nothing to see grow: an open Book, or reduced motion
    if (!still && ((!front && !back) || this.params.jumpZoom)) this.grow.x.x = 1;
    this.growing = !still && this.grow.x.x < 1;
    this.reportTurning(); // at once: the host's still image has the grown size
    this.draw();
    if (this.growing) this.wake();
  }

  /** How far a closed Book has grown, 0 (the open one's size) to 1. */
  get grown(): number {
    return this.grow.x.x;
  }

  /**
   * Whether the end card is drawn as it will stay, its pictures sharp. Until it is, no Turn shows it: one asked for waits,
   * so there is never a hole or a blur in its place (#425).
   */
  setEndReady(ready: boolean): void {
    if (!ready) {
      this.endReady = false;
      return;
    }
    // two frames on, the browser has drawn it
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        this.endReady = true;
        this.turnWaiting(true);
        this.hoverAgain();
      }),
    );
  }

  /**
   * Whether all a new Turn of Sheet `sheet` shows is in: for the last Page's, the end card under it; for the back Board's,
   * also the Back cover and the last Pages. A closed Cover never waits: what it shows is loaded first (`setPages`).
   */
  private readyFor(sheet: number, dir: 1 | -1): boolean {
    if (this.ctrl.isBack(sheet)) return this.boardReady;
    const last = this.sheetCount - 1 - Number(this.hasBack);
    return this.endReady || dir < 0 || sheet === 0 || sheet !== last;
  }

  /** The Sheet a waiting Turn is of. */
  private wished(dir: 1 | -1): [sheet: number, dir: 1 | -1] {
    return [dir > 0 ? this.ctrl.index : this.ctrl.index - 1, dir];
  }

  private get boardReady(): boolean {
    // zoomed in, textures are made only as they show (`nearby`)
    const end = this.pageCount;
    const made = [end - 2, end - 1, end, ...this.endpaper(end)].every((i) => i < 0 || this.textures.has(i));
    return this.endReady && (this.detail > 1 || made);
  }

  private stopWaiting(): void {
    clearTimeout(this.waiting?.timer);
    this.waiting = undefined;
  }

  /** Makes the back Board's Turn that was asked for; `ifReady`: only when its pictures are in. */
  private turnWaiting(ifReady = false): void {
    const wish = this.waiting;
    if (!wish || this.disposed || (ifReady && !this.readyFor(...this.wished(wish.dir)))) return;
    const may = this.ctrl.mayTurn;
    this.stopWaiting();
    this.ctrl.mayTurn = undefined;
    if (wish.dir > 0) this.next();
    else this.prev();
    this.ctrl.mayTurn = may;
  }

  /** Where a vertical drag goes; without one, vertical drags do nothing. */
  setVerticalDrag(handler: ((drag: VerticalDrag) => void) | undefined): void {
    this.ctrl.onVertical = handler;
  }

  /** Apply a changed parameter. */
  update(key?: keyof Params): void {
    if (key === 'layout') {
      this.stage.layout = this.params.layout;
      this.ctrl.reset(this.sheetCount, this.within(0));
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

  /**
   * The right Page's lower corner lifts by itself and lies down again: a hint that it can be pulled (#477). It is no
   * Turn: nothing is reported, and whatever the Visitor does takes the Page over. False when it cannot now, as a Sheet
   * moves or what lies under it is not in; true also when a corner is up already, under the mouse.
   */
  lift(): boolean {
    if (this.ctrl.lifted) return true;
    // about as large on the screen for a phone's Page, held upright or on its side, as for a desktop's
    const size = Math.min(1, this.view.pageH);
    const how = this.full ? { dx: 0.34 * size, dy: 0.24 * size } : { dx: 0.26, dy: 0.16 };
    if (this.moving || !this.ctrl.lift({ dir: 1, top: false }, { ...how, up: 8, down: 8 }, HINT_UP)) return false;
    this.wake();
    return true;
  }

  /** A corner of Sheet `sheet` may lift: all it shows is in, so nothing is loaded for it, and the view is not zoomed in. */
  private mayLift(sheet: number): boolean {
    if (this.loading || this.opening || this.paused || !this.params.lifts || zoomed()) return false;
    const [front, back] = [this.frontPage(sheet), this.backPage(sheet)];
    const shows = [front, back, this.frontPage(sheet + 1), sheet > 0 ? this.backPage(sheet - 1) : -1];
    return this.readyFor(sheet, 1) && shows.every((i) => i < 0 || i >= this.pageCount || this.textures.has(i));
  }

  /** Jump to a position without animation; while the Pages load, where they open. */
  goTo(index: number): void {
    this.stopWaiting();
    if (this.loading) {
      this.openIndex = index;
      return;
    }
    this.ctrl.reset(this.sheetCount, this.within(index));
    this.reportTurning(); // a Sheet in flight is gone: all lie flat
    this.draw();
    const told = this.lastIndex;
    this.emitPage();
    // the same place after `setParams` (reduced motion switched), which dropped every texture: a closed Back cover would
    // not open under a drag until the Pages next to it are made again (#456)
    if (this.lastIndex === told && !this.opening) this.nearby();
  }

  get sheetCount(): number {
    const n = this.params.layout === 'spread' ? Math.ceil(this.pageCount / 2) : this.pageCount;
    return n && this.hasBack ? n + 1 : n;
  }

  /** The Pages, Cover included; the Back cover is none. */
  private get pageCount(): number {
    return Math.max(0, this.textures.count - Number(this.hasBack));
  }

  /** The image at the front of Sheet `index`: the Back cover's from the end card on, where there is one. */
  private imageAt(index: number, count = this.pageCount): number {
    const i = this.params.layout === 'spread' ? 2 * index : index;
    return this.hasBack ? Math.min(i, count) : i;
  }

  /**
   * The Board's colour, a CSS colour; `right`: its right half's, the Back cover's (#468). `spine`: the band along the
   * Cover's spine, which the Board takes at the spine as a printed hardcover's spine cloth: its colour and its width as a
   * share of the Cover's (#208).
   * `backBand`: the Back cover's; without one it has no cloth, no Joint and no spine shade (#425).
   */
  setBoard(colour: string, right = colour, spine?: { colour: string; width: number }, backBand?: BackBand): void {
    this.backBand = backBand;
    this.boardColour.set(colour);
    this.rightColour.set(right);
    this.spineBand = spine ? { colour: new Color(spine.colour), width: spine.width } : undefined;
    this.draw();
  }

  /** Start the on-demand loop (it stops by itself when nothing moves). */
  wake(): void {
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** The Page on the last Sheet's back (`lastBack`), once the Book at image `at` is a Turn or two from showing it. */
  private endpaper(at: number): number[] {
    const own = this.pageCount % 2 === 0; // the last Sheet's back is a Page of its own
    if (this.lastBack === undefined || own || this.params.layout !== 'spread' || at + 3 < this.pageCount) return [];
    return [this.lastBack];
  }

  /**
   * Pages `from` to `to` (not included), and the `endpaper` of a Book at `at`: their textures drawn off the main
   * thread, then uploaded one a frame while no Turn moves. Made on it, or in one task, they would cost a host's animation (the Opening, which the viewer starts
   * under, #239, #254) or a Turn (#285) frames. False when the viewer closed meanwhile.
   */
  private async ahead(from: number, to: number, at = from): Promise<boolean> {
    const pages = this.endpaper(at).filter((i) => i < from || i >= to);
    for (let i = Math.max(0, from); i < Math.min(this.textures.count, to); i++) pages.push(i);
    await Promise.all(pages.map((i) => this.prepare(i)));
    if (this.disposed) {
      this.textures.dispose(); // the ones that came in after it closed
      return false;
    }
    for (const i of pages) {
      while (this.moving && !this.disposed) await new Promise(requestAnimationFrame);
      if (this.disposed) return false;
      const t = this.tex(i);
      if (t) this.renderer.initTexture(t);
      await new Promise(requestAnimationFrame);
    }
    this.turnWaiting(true);
    if (!this.disposed) this.hoverAgain();
    return !this.disposed;
  }

  /**
   * The first textures are still being made (`setPages`): a frame drawn now would make them itself, on the main thread,
   * ~100 ms in the middle of the Opening's zoom when the Pages are in at once (#425). Not in a Turn already asked for.
   */
  private get waitsForFirst(): boolean {
    return this.opening && !this.moving;
  }

  /** A Turn, or a closed Book growing. */
  private get moving(): boolean {
    return this.ctrl.animating || this.growing;
  }

  /** The host moves something over the Book, or hides it for a motion: no picture is asked for again or swapped meanwhile. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused || !this.ctrl.lifted) return;
    this.ctrl.dropLifts();
    this.draw();
  }

  /** Waits for a frame in which nothing moves, one after another for each call; false when the viewer closed. */
  private stillFrame(): Promise<boolean> {
    const next = this.lastStill.then(async () => {
      do await new Promise(requestAnimationFrame);
      while ((this.moving || this.paused) && !this.disposed);
      return !this.disposed;
    });
    this.lastStill = next;
    return next;
  }
  private lastStill: Promise<unknown> = Promise.resolve();

  /** The long side, CSS px, each image is shown at: the Cover's and the Back cover's closed. Measured at the first call. */
  private longs(): (i: number) => number {
    let places: ReturnType<typeof bookPlaces> | undefined;
    return (i) => {
      places ??= this.measure()?.places;
      if (!places) return 0;
      if (this.full) {
        const { w, h } = this.full.place(i, { w: places.fit.pageW, h: places.fit.h });
        return Math.max(w, h);
      }
      const closed = i === 0 ? places.front : this.hasBack && i === this.textures.last ? places.back : null;
      return closed ? Math.max(closed.large.w, closed.large.h) : places.fit.pageLong;
    };
  }

  /** Makes `tex(page)` off the main thread. */
  private prepare(page: number): Promise<void> {
    return this.textures.prepare(page, ...this.textureSize(page));
  }

  /** The size a Page's texture has, and whether its image fills it: the Cover (0) and the Back cover fill their Boards. */
  private textureSize(page: number): TextureSize {
    const { coverPx, backPx, pagePx, dpr } = this.view;
    const back = this.hasBack && page === this.pageCount;
    const cover = !this.full && (page === 0 || back);
    return [...(page === 0 ? coverPx : back ? backPx : pagePx), cover, cover ? this.coverDpr(dpr) : dpr];
  }

  /** A closed Cover's texture px per CSS px; a pinch zoom makes them finer, as a Page's (#440). */
  private coverDpr(dpr: number): number {
    return Math.min(dpr, COVER_DPR * this.detail);
  }

  /** Texture of Page i at the current device-pixel size. */
  tex(page: number): Texture | null {
    if (page < 0 || page >= this.textures.count) return null;
    return this.textures.get(page, ...this.textureSize(page));
  }

  /**
   * Draws the Book as fine as the zoom shows it, and as at first once back at normal size: not during the pinch or a
   * Turn, as it makes a new drawing buffer and new textures (#440).
   */
  private sharpen(): void {
    clearTimeout(this.zoomTimer);
    this.zoomTimer = setTimeout(() => {
      if (this.disposed) return;
      if (this.opening || this.moving) return this.sharpen();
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
    // a phone's Page reaches past the window, under the browser's bars
    const own = this.full ? this.opts.container : undefined;
    return {
      w: Math.max(window.innerWidth, page?.clientWidth ?? 0, own?.clientWidth ?? 0) + 1,
      h: Math.max(window.innerHeight, page?.clientHeight ?? 0, own?.clientHeight ?? 0) + 1,
    };
  }

  /** Which Pages show, or are one Turn away, with the Book at image `at`. */
  private inSight(at: number): (i: number) => boolean {
    const end = this.endpaper(at);
    return (i) => Math.abs(i - at) <= 1 || end.includes(i);
  }

  /** The Pages the next Turn either way shows are made ahead; zoomed in, their textures are too large to keep several. */
  private nearby(): void {
    const at = this.imageAt(this.ctrl.index);
    if (this.full) {
      // as large as a phone's screen each, and its memory is small: a Turn or two either way
      const step = this.params.layout === 'spread' ? 2 : 1;
      const near = (i: number) => (i > at - 2 * step && i <= at + 2 * step) || this.endpaper(at).includes(i);
      if (this.detail > 1) return this.textures.keep(this.inSight(at));
      void this.ahead(at - 2 * step + 1, at + 2 * step + 1, at).then(
        (open) => open && at === this.imageAt(this.ctrl.index) && !this.moving && this.textures.keep(near),
      );
    } else if (this.detail === 1) void this.ahead(at - 3, at + 3, at);
    else this.textures.keep(this.inSight(at));
  }

  dispose(): void {
    if (this.ctrl.pointer) this.ctrl.cancel(this.ctrl.pointer.id); // or the host waits for the drag's end for good
    this.disposed = true;
    this.stopWaiting();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro.disconnect();
    for (const f of this.off) f();
    this.textures.dispose();
    this.view.cssW = 0; // draw() is a no-op from now on, for an image upgrade that lands late
    this.sheetGeo.dispose();
    this.coverGeo.dispose();
    this.backGeo.inside.dispose();
    this.backGeo.back.dispose();
    for (const m of [...this.sheetPool, this.underLeft, this.underRight]) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.reportTurning(false);
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // free the context now: React Strict Mode mounts twice
    this.canvas.remove();
    this.press?.remove();
  }

  // ---------- layout ----------

  /** Where the Book lies in the container, in CSS px (`bookPlaces`); null while the container has no size. */
  private measure() {
    const c = this.opts.container;
    const { width, height } = c.getBoundingClientRect();
    if (width < 1 || height < 1) return null;
    const spread = this.params.layout === 'spread';
    const box: Box = { w: width, h: height, room: this.opts.room?.(c) };
    const { coverAspect, backAspect } = this;
    const places = this.full
      ? fullPlaces(box, spread)
      : bookPlaces({ aspect: this.aspect ?? this.textures.aspect, coverAspect, backAspect }, box, spread);
    return { spread, places };
  }

  private zoomFor(closed: Closed): Zoom {
    return this.places ? zoomAt(this.places, closed, this.grow.x.x) : this.zoom;
  }

  /**
   * Points the camera at the Book as far as it is closed now. Its view is moved and scaled, and the canvas keeps its
   * size: a new drawing buffer in the middle of a motion would cost frames (#254).
   */
  private aim(): void {
    const closed = this.ctrl.closed();
    const { sx, sy, x, y } = (this.zoom = this.zoomFor(closed));
    const { boxW, boxH } = this.view;
    const { left, top, w, h } = this.window;
    const at = [boxW, boxH, (-left - x) / sx, (-top - y) / sy, w / sx, h / sy] as const;
    const key = at.join();
    if (key !== this.aimed) {
      this.aimed = key;
      this.camera.setViewOffset(...at); // sets the aspect and the projection
    }
    if (!this.press || !this.places) return;
    const shut = closed.front ? this.places.front : closed.back ? this.places.back : null;
    const display = shut ? 'block' : 'none';
    if (this.press.style.display !== display) this.press.style.display = display;
    if (!shut) return;
    // no further than the screen
    const { large } = shut;
    const [x0, y0] = [Math.max(large.x, -left), Math.max(large.y, -top)];
    const [x1, y1] = [Math.min(large.x + large.w, w - 1 - left), Math.min(large.y + large.h, h - 1 - top)];
    const place = `${y0}px ${x1}px ${y1}px ${x0}px`;
    if (place === this.pressed) return;
    this.pressed = place;
    Object.assign(this.press.style, {
      left: `${x0}px`,
      top: `${y0}px`,
      width: `${x1 - x0}px`,
      height: `${y1 - y0}px`,
    });
  }

  layout(): void {
    const p = this.params;
    const m = this.measure();
    if (!m) return;
    const { spread, places } = m;
    const { w, h, x: ox, y: oy, pageW: pageCssW, board } = places.fit;
    this.places = places;
    // The camera frames the container with the Page (or Spread) centred in it; whole-px offsets keep the Page on the
    // pixel grid. The canvas covers the screen and shows its part of that view, so a lifted Sheet is drawn over
    // whatever is round the Book, up to the screen edges (#70); at rest everything outside the Page stays transparent.
    // The canvas starts a whole number of px up and left of the container, so it keeps the container's fraction of a
    // px and the Page lands on the same device pixels as in a container-sized canvas; the extra px covers that fraction.
    const bw = w + 2 * ox;
    const bh = h + 2 * oy;
    const rect = this.opts.container.getBoundingClientRect();
    // a phone's Page is the screen, and moves with the page: scrolled or zoomed in, the canvas stays on it
    const [left, top] = this.full ? [0, 0] : [Math.ceil(rect.left), Math.ceil(rect.top)];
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
    // a texture as large as the closed Cover; as it Turns and shrinks, its mip levels serve
    const px = ({ w, h }: Rect): [number, number] => {
      const dpr = this.coverDpr(v.dpr);
      return [Math.round(w * dpr), Math.round(h * dpr)];
    };
    v.coverPx = px(places.front.large);
    v.backPx = px(places.back.large);
    const coverCssW = places.front.flat.w;
    const backCssW = places.back.flat.w;
    const B = board / pageCssW;
    const C = coverCssW / pageCssW;
    const K = backCssW / pageCssW;
    const changed =
      Math.abs(H - v.pageH) > 1e-9 ||
      Math.abs(B - v.board) > 1e-9 ||
      Math.abs(C - v.coverW) > 1e-9 ||
      Math.abs(K - v.backW) > 1e-9 ||
      this.sheetGeo.parameters.widthSegments !== Math.round(p.mesh);
    v.pageH = H;
    v.board = B;
    v.coverW = C;
    v.backW = K;
    v.px = 1 / pageCssW;
    this.stage.pageH = H;
    this.stage.board = B;
    this.stage.coverW = C;
    this.stage.backW = K;
    this.stage.layout = p.layout;
    if (changed) {
      this.ctrl.dropLifts(); // posed on the Page's old shape
      this.rebuildGeometry();
    }
    const cam = this.camera;
    cam.fov = p.fov;
    const dist = bh / pageCssW / 2 / Math.tan((p.fov * Math.PI) / 360);
    cam.position.set(spread ? 0 : 0.5, H / 2, dist);
    cam.near = dist * 0.05;
    cam.far = dist * 3;
    this.window = { left, top, w: screenW, h: screenH };
    this.aimed = ''; // the camera itself changed
    this.aim();
    this.opts.onLayout?.({ x: spread ? ox + pageCssW : ox, y: oy, w: pageCssW, h });
    this.draw();
    this.upgrade();
  }

  /** Larger copies where the Book needs them; zoomed in, only of the Pages in sight. `retry`: this Page's failed picture. */
  private upgrade(retry?: number): void {
    const at = this.imageAt(this.ctrl.index);
    const which = retry !== undefined ? (i: number) => i === retry : this.detail === 1 ? undefined : this.inSight(at);
    const long = this.longs();
    void this.textures
      .upgrade(
        (i) => long(i) * this.detail,
        (i) => this.textureSize(i),
        () => this.stillFrame(),
        which,
        retry !== undefined,
      )
      .then((changed) => {
        this.again();
        if (!changed) return;
        if (this.disposed) return this.textures.dispose();
        this.draw();
        if (!this.opening) this.nearby(); // uploaded now, not in a Turn
      });
  }

  /** While Pages miss their picture, asks for it again in a while, with nothing moving; each comes in by itself. */
  private again(wait = AGAIN[this.agains]): void {
    if (this.disposed || this.againTimer || wait === undefined || !this.textures.failed.length) return;
    this.againTimer = setTimeout(async () => {
      if (!(await this.stillFrame())) return;
      this.againTimer = undefined;
      // zoomed in, pictures are large: only those in sight, and with none there this was no try
      const seen = this.detail === 1 ? () => true : this.inSight(this.imageAt(this.ctrl.index));
      const pages = this.textures.failed.filter(seen);
      if (!pages.length) return this.again();
      this.agains++;
      for (const i of pages) this.upgrade(i);
    }, wait * 1000);
  }

  /** The waits start over: the browser is online again, or the Visitor turned to another Page. */
  private askAnew(wait?: number): void {
    this.stopAgain();
    this.again(wait);
  }

  private stopAgain(): void {
    clearTimeout(this.againTimer);
    this.againTimer = undefined;
    this.agains = 0;
  }

  private rebuildGeometry(): void {
    const { pageH: H, board: B, coverW: C, backW: K } = this.view;
    const sx = Math.max(1, Math.round(this.params.mesh));
    const sy = Math.max(1, Math.round(this.params.mesh * H));
    this.sheetGeo.dispose();
    this.coverGeo.dispose();
    this.backGeo.inside.dispose();
    this.backGeo.back.dispose();
    this.sheetGeo = new PlaneGeometry(1, H, sx, sy).translate(0.5, H / 2, 0);
    // the front Board: as tall as the Board's outline, its own shape across, from the spine (x = 0)
    this.coverGeo = new PlaneGeometry(C, H + 2 * B, sx, sy).translate(C / 2, H / 2, 0);
    const board = (w: number) => new PlaneGeometry(w, H + 2 * B).translate(w / 2, H / 2, 0); // stiff: no mesh to bend
    this.backGeo = { inside: board(1 + B), back: board(K) };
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

  /** The Page on the front of Sheet j; none (-1) on the back Board, where the end card lies. */
  private frontPage(j: number): number {
    if (this.ctrl.isBack(j)) return -1;
    return this.params.layout === 'spread' ? 2 * j : j;
  }

  private backPage(j: number): number {
    if (this.ctrl.isBack(j)) return this.pageCount;
    if (this.params.layout !== 'spread') return -1;
    return 2 * j + 1 < this.pageCount ? 2 * j + 1 : (this.lastBack ?? -1);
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
    const { pageH: H, board: B, coverW: C, backW } = this.view;
    // the look's sizes are CSS px of the screen, however large the Book is drawn (#426)
    const px = this.view.px / this.zoom.sx;
    const corner = COVER_CORNERS.map((c) => c * px) as [number, number];
    u.uSize.value.set(1, H);
    // the Board's outline with its rounded corners; the Cover's front its own, as on the Shelf (#198)
    const back = sheet >= 0 && this.ctrl.isBack(sheet);
    const cover = sheet === 0 || back;
    const turningBack = !!t && this.ctrl.isBack(t.sheet); // for its shadow
    u.uRect.value.set(1 + B, -B, H + B);
    u.uCoverW.value = back || turningBack ? backW : C;
    u.uInsideW.value = C;
    u.uBackBoard.value = back || turningBack ? 1 : 0;
    u.uCorner.value.set(cover ? corner[0] : 0, this.full ? 0 : corner[1]); // the Board has no edge at the spine: square there
    u.uPx.value = px;
    setLook(u, this.renderer);
    u.uSpine.value = cover ? COVER_SPINE * px : 0;
    u.uBoard.value.copy(back ? this.rightColour : this.boardColour);
    u.uSpineColour.value.copy(this.spineBand?.colour ?? this.boardColour);
    u.uSpineW.value = (this.spineBand?.width ?? 0) * C; // page widths from the spine
    u.uBackSpineW.value = (this.backBand?.width ?? 0) * backW;
    u.uBackLeft.value = this.backBand?.side === 'left' ? 1 : 0;
    u.uShadow.value = p.shadow;
    u.uShadowSigma.value = p.shadowSigma;
    u.uBoardShadow.value = p.boardShadow;
    u.uFlapShadow.value = p.flapShadow;
    u.uFlapSigma.value = p.flapSigma;
    // the Cover and the back Board Turn as stiff boards, and cast a board's shadow (#161, #425); the back one lies turned
    // over once closed
    const stiff = t ? t.sheet === 0 || turningBack : back;
    u.uStiff.value = stiff ? boardAngle(t ? this.ctrl.turnedPart(t) : 1) : -1;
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
    if (!this.view.cssW || !this.primed || this.waitsForFirst) return;
    this.aim();
    const p = this.params;
    const turns = [...this.ctrl.turns].sort((a, b) => b.sheet - a.sheet);
    const { left, right } = this.ctrl.underSheets();
    const n = this.sheetCount;
    const spread = p.layout === 'spread';
    const closing = this.ctrl.closing;
    const topTurn = turns[0] ?? null; // highest Sheet: directly above the right-hand stack
    const bottomTurn = turns[turns.length - 1] ?? null;

    const ur = this.underRight.material.uniforms as unknown as U;
    this.applyShared(ur, topTurn);
    ur.uBoard.value.copy(this.rightColour);
    ur.uActive.value = topTurn?.axis ? 1 : 0;
    // the closed Cover is a Sheet at rest (drawn below, as it Turns), over the Page under it
    const closed = right === 0 && n > 0;
    const below = closed ? 1 : right;
    const rt = below < n ? this.tex(this.frontPage(below)) : null;
    ur.uTex.value = rt;
    ur.uHasTex.value = rt ? 1 : 0;
    // not before the Pages are in: the closed Book's Cover shows under the canvas; nor once the back Board has left it
    ur.uFrame.value = !this.full && n > 0 && (!this.hasBack || right < n) ? 1 : 0;
    ur.uPageX.value = 0;

    const ul = this.underLeft.material.uniforms as unknown as U;
    this.applyShared(ul, bottomTurn);
    ul.uActive.value = bottomTurn?.axis ? 1 : 0;
    // the closed Back cover is a Sheet at rest too, over the Page under it
    const closedBack = n > 0 && left === n - 1 && this.ctrl.isBack(left);
    const under = closedBack ? left - 1 : left;
    // a left Sheet with no back Page (the last of an odd count) shows its front see-through, as in flight
    const seeThrough = under >= 0 && this.backPage(under) < 0;
    // where one Page is shown, the turned ones come into view only as the Book moves over: no pop beside it
    this.underLeft.visible = spread || closing > 0;
    ul.uFade.value = spread ? 1 : Math.min(1, 4 * closing);
    const lt =
      this.underLeft.visible && under >= 0 ? this.tex(seeThrough ? this.frontPage(under) : this.backPage(under)) : null;
    ul.uTex.value = lt;
    ul.uHasTex.value = lt ? 1 : 0;
    ul.uSeeThrough.value = seeThrough ? 1 : 0;
    ul.uFrame.value = !this.full && under >= 0 ? 1 : 0; // the Cover's back, once it is turned
    ul.uPageX.value = -1;
    // the same paper as while it Turned (#509); the Cover (Sheet 0) is a Board
    const { paper, backWhite } = !spread && under > 0 ? ONE_PAGE : p;
    ul.uPaper.value.set(...paper);
    ul.uBackWhite.value = backWhite;
    ul.uBackShade.value = p.backShade;

    const r = this.renderer;
    r.clear();
    r.render(this.underScene, this.camera);
    const sheets = [
      ...(closed ? [{ sheet: 0, t: null }] : []),
      ...(closedBack ? [{ sheet: left, t: null }] : []),
      ...this.ctrl.drawOrder().map((t) => ({ sheet: t.sheet, t })),
    ];
    sheets.forEach(({ sheet, t }, i) => {
      const m = this.sheetMesh(i);
      const u = m.material.uniforms as unknown as U;
      this.applyShared(u, t, sheet);
      // the back Board's inside has a hole for the end card, drawn under the canvas: nothing below may show in it
      const inside = this.ctrl.isBack(sheet) && u.uStiff.value < Math.PI / 2;
      m.material.blending = inside ? CustomBlending : NormalBlending;
      m.geometry =
        sheet === 0
          ? this.coverGeo
          : this.ctrl.isBack(sheet)
            ? this.backGeo[inside ? 'inside' : 'back']
            : this.sheetGeo;
      u.uFront.value = this.tex(this.frontPage(sheet));
      const bp = this.backPage(sheet);
      u.uBack.value = bp >= 0 ? this.tex(bp) : null;
      u.uHasBack.value = bp >= 0 ? 1 : 0;
      // a paper Page where one Page is shown is warm paper (#509); a Board (`uStiff`) and a Spread's Pages keep the params
      const onePage = !spread && u.uStiff.value < 0;
      const { paper, backWhite, selfShadow, highlight } = onePage ? ONE_PAGE : p;
      u.uPaper.value.set(...paper);
      u.uBackWhite.value = backWhite;
      u.uBackShade.value = p.backShade;
      u.uSelfShadow.value = selfShadow;
      u.uHighlight.value = highlight;
      u.uHlPos.value = p.hlPos;
      u.uHlWidth.value = p.hlWidth;
      r.clearDepth();
      r.render(m, this.camera);
    });
    this.moveEnd(closing);
    this.reportTurning();
  }

  /**
   * The end card lies on the back Board's inside: the host turns and zooms its element with it, seen by the canvas's
   * camera. While the Book closes on its Cover the card is under the Pages, and could show beside a larger Book: hidden
   * then, but not where the last Page Turns before the Cover has settled (quick presses), as nothing else lies there.
   */
  private moveEnd(closing: number): void {
    const { cssW, cssH, boxH } = this.view;
    const angle = boardAngle(closing);
    let transform = '';
    const { front } = this.ctrl.closed();
    const last = this.sheetCount - 1 - Number(this.hasBack);
    const bare = this.ctrl.underSheets().right > last; // no Page over it but one that Turns
    if (((closing > 0 && closing < 1) || (front > 0 && bare)) && this.places) {
      const { fit } = this.places;
      const spread = this.params.layout === 'spread';
      const [left, top] = [spread ? fit.x + fit.pageW : fit.x, fit.y];
      // the camera looks at the box's middle: the spine of a Spread, the middle of one Page
      const x = spread ? 0 : cssW / 2;
      const y = cssH / 2;
      const far = boxH / 2 / Math.tan((this.params.fov * Math.PI) / 360);
      const { sx, sy, x: mx, y: my } = this.zoom;
      const zoom = `translate(${mx + (sx - 1) * left}px, ${my + (sy - 1) * top}px) scale(${sx}, ${sy})`;
      transform = `${zoom} translate(${x}px, ${y}px) perspective(${far}px) translate(${-x}px, ${-y}px) rotateY(${-angle}rad)`;
    }
    const hidden = angle >= Math.PI / 2 || (!!this.opts.room && front > 0 && !bare);
    if (transform === this.endPose.transform && hidden === this.endPose.hidden) return;
    this.endPose = { transform, hidden };
    this.opts.onEndMove?.(this.endPose);
  }

  private reportTurning(now = this.ctrl.turning || this.growing): void {
    if (this.lifted !== this.ctrl.lifted) {
      this.lifted = this.ctrl.lifted;
      this.opts.container.toggleAttribute('data-lifted', this.lifted);
    }
    if (now === this.turning) return;
    this.turning = now;
    if (!now) this.showHand(); // the Book may have opened, or closed, under a mouse that lies still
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
    if (this.growing) {
      const { omega, zeta } = this.params;
      stepSpring(this.grow, GROWN, omega, zeta, dt);
      if (isSettled(this.grow, GROWN)) {
        this.growing = false;
        this.grow.x.x = 1;
      }
    }
    this.draw();
    this.emitPage();
    if (this.moving) this.wake();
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
    if (i === this.lastIndex || !this.textures.count || this.waitsForFirst) return; // the first report comes once the pages are in
    this.lastIndex = i;
    this.opts.onPageChange?.(i);
    // the Pages the next Turn either way shows: a Turn that met them here would draw and upload them in its frames
    if (!this.opening) this.nearby();
    this.askAnew();
    if (this.detail > 1) this.upgrade();
  }

  // ---------- input ----------

  /** The press is a mouse's, whose `buttons` tell whether it is still held. */
  private mouse = false;
  /** Where the mouse last was over the container, and whether on a control of the End card. */
  private mouseAt: { cx: number; cy: number; control: boolean } | undefined;

  /** The mouse's hand over the Book: open, closed while it holds it, and the usual pointer beside the Book and on a control. */
  private hand(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    this.mouseAt = { cx: e.clientX, cy: e.clientY, control: !!(e.target as Element).closest?.(CONTROLS) };
    this.showHand();
  }

  private showHand(): void {
    if (!this.mouseAt) return;
    const { cx, cy, control } = this.mouseAt;
    const open = !control && this.ctrl.over(cx, cy) ? 'grab' : '';
    const { pointer } = this.ctrl;
    const holds = pointer && (!pointer.outside || pointer.state === 'dragging'); // a click beside the Book holds nothing
    this.opts.container.style.cursor = holds ? 'grabbing' : open;
  }

  private hover(at: { cx: number; cy: number } | null): void {
    this.ctrl.hover(zoomed() ? null : at);
    if (this.ctrl.lifted && this.ctrl.animating) this.wake();
  }

  /** What a lift shows has come in: the mouse may be waiting at a corner, with no further move. */
  private hoverAgain(): void {
    this.ctrl.liftHovered();
    if (this.ctrl.lifted) this.wake();
  }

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
      if ((e.target as Element).closest(CONTROLS)) return;
      if (scrollsText(e.target)) return; // the finger scrolls it
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic or already released pointer */
      }
      this.mouse = e.pointerType === 'mouse';
      this.ctrl.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.hand(e);
      this.wake();
    });
    // under a mouse the Book is there to be taken: an open hand, and near a Page's outer edge its corner lifts (#478)
    on('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.hand(e);
      const free = !e.buttons && !(e.target as Element).closest(CONTROLS);
      this.hover(free ? { cx: e.clientX, cy: e.clientY } : null);
    });
    on('pointerleave', () => {
      this.mouseAt = undefined;
      this.hover(null);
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
    // on the window, before anything else hears them: the canvas is hidden while the Switch's cube stands in for it
    const onWindow = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(type, fn, true);
      this.off.push(() => window.removeEventListener(type, fn, true));
    };
    // The release of a mouse may never come (a system menu, another window): then the cube would wait for it for good.
    // Any sign that the button is up, or that the Visitor went on to something else, ends the drag.
    const letGo = () => {
      this.ctrl.letGo();
      this.committed();
      this.wake();
    };
    const lost = (e: MouseEvent) => this.ctrl.pointer !== null && this.mouse && !(e.buttons & 1);
    onWindow('pointerdown', (e) => {
      if (this.mouse && this.ctrl.pointer && e.button === 0) letGo();
    });
    onWindow('wheel', (e) => {
      if (lost(e)) letGo();
    });
    onWindow('keydown', () => {
      if (this.ctrl.pointer?.state === 'vertical') letGo();
    });
    onWindow('contextmenu', () => {
      if (this.mouse && this.ctrl.pointer) letGo();
    });
    onWindow('pointermove', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      if (lost(e)) return letGo();
      this.ctrl.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.wake();
    });
    onWindow('pointerup', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      this.ctrl.up(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.hand(e);
      this.committed();
      this.wake();
    });
    on('wheel', (e) => {
      if (zoomed()) return; // it moves the view
      const { axis, d } = swipeAxis(e);
      if (axis ? axis === 'y' : Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault(); // no browser back/forward swipe
      if (axis && this.ctrl.wheel(d, 0, e.timeStamp)) this.wake();
    });
    onWindow('pointercancel', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      this.ctrl.cancel(e.pointerId);
      this.wake();
    });
  }
}
