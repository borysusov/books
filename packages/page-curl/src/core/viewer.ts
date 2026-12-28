// The viewer: a Book on a canvas whose Pages Turn. It loads the pictures, lays the Book out, and draws a frame only while
// something moves. Input, camera, drawing and the Turns themselves are in files of their own. No framework here: the React
// component is a thin host around it.

import { Vector2, WebGLRenderer, type Texture } from 'three';
import { BookInput } from './book-input';
import { BookCamera } from './book-camera';
import { BookDrawing } from './book-drawing';
import { BookOrder } from './book-order';
import { DEFAULTS } from './config';
import { bookPlaces, fullPlaces, type Box, type Places, type Rect } from './frame';
import { prime, takeRenderer } from './gpu-setup';
import { boardAngle } from './math';
import { TurnController, type VerticalDrag } from './gesture';
import { placingOf, type Full } from './full';
import type { PageSource } from './pick';
import { isSpread, type Layout, type Stage } from './stage';
import { PageTextures, type TextureSize } from './textures';
import { turnSwipe } from './wheel';
import { detailAt, onZoom, touchAction, zoomed } from './zoom';

export type EndPose = { transform: string; hidden: boolean };

export type ViewerOptions = {
  /** The viewer fills this element; its size is the host's job. */
  container: HTMLElement;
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
  /** The number of Sheets turned: told once the Pages load, then as each Turn is committed, not when it lands. */
  onPageChange?(index: number): void;
  /**
   * A Sheet is in flight (true), or all lie still again (false). While one is, the canvas is see-through wherever no Sheet
   * lies yet (the left of a Spread while the Cover Turns): a host picture under it must not show there.
   */
  onTurning?(turning: boolean): void;
  /** A vertical drag (the axis locks at the drag threshold). Without it a vertical drag does nothing. */
  onVerticalDrag?(drag: VerticalDrag): void;
  /** A drag takes hold of a Page: the Visitor pulls it. */
  onPull?(): void;
};

/** A closed Cover has at most so many texture px per CSS px: its copy has no more, and a phone's memory is small. */
const COVER_DPR = 2;
/** The hint that a Page can be pulled (`lift`): its corner is up for so long, seconds, so about 1.5 s with its way down. */
const HINT_UP = 0.95;
/** The back Board waits this long, ms, for its pictures: one that never comes in must not lock the Book. */
const BOARD_CAP = 3000;
/** A Page's picture that failed to load is asked for again after so many seconds, one after another (#450). */
const RETRY_AFTER = [1, 2, 4, 8, 15, 30, 60];

export class Viewer {
  private readonly ctrl: TurnController;
  private readonly input: BookInput;
  readonly renderer: WebGLRenderer;
  readonly camera: BookCamera;
  readonly textures: PageTextures;
  /** The Book's sizes in Page widths (`BookShape`), and in px of its textures. */
  readonly view = {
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
  /**
   * A Page's width / height, the original image's; 3:4 until the host tells it. Never a loaded copy's: that is rounded to
   * whole px, and `fitPage` could round the Book a px apart from the host's own still image (#187).
   */
  private aspect = 0.75;
  /** The Cover's width / height, the original image's: it keeps its own shape (`coverWidth`). Without it, the Board's outline. */
  private coverAspect: number | undefined;
  /** The Back cover's, by the same rule. */
  private backAspect: number | undefined;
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
  private readonly order: BookOrder;
  private readonly drawing: BookDrawing;
  private readonly ro: ResizeObserver;
  /** It has a place on the screen: until then, and once disposed, it draws nothing. */
  private laidOut = false;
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
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retries = 0;

  constructor(opts: ViewerOptions) {
    this.opts = opts;
    const c = opts.container;
    if (getComputedStyle(c).position === 'static') c.style.position = 'relative';
    // horizontal drags Turn Pages, vertical drags go to the host; two fingers are the browser's, to zoom (#440)
    c.style.touchAction = touchAction();
    c.style.userSelect = 'none';
    c.style.setProperty('-webkit-user-select', 'none');
    c.style.setProperty('-webkit-touch-callout', 'none');

    this.renderer = takeRenderer();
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
    this.camera = new BookCamera(c, !!opts.room);
    this.textures = new PageTextures(this.renderer);
    void prime(this.renderer).then(() => {
      this.primed = true;
      if (!this.opening && !this.disposed) this.draw();
    });

    this.stage = {
      layout: 'single',
      pageH: this.view.pageH,
      nSheets: 0,
      project: (cx, cy, h, closed) => this.camera.project(cx, cy, h, closed),
    };
    this.order = new BookOrder(this.stage, this.textures);
    this.ctrl = new TurnController(this.stage, opts.onVerticalDrag && ((d) => opts.onVerticalDrag?.(d)));
    this.drawing = new BookDrawing({
      renderer: this.renderer,
      camera: this.camera.lens,
      ctrl: this.ctrl,
      order: this.order,
      shape: this.view,
      tex: (i) => this.tex(i),
    });

    this.ctrl.swipe = turnSwipe;
    this.ctrl.mayTurn = (sheet, dir, press) => {
      this.stopWaiting(); // for a newer wish, and at a press: a Switch may come of it
      if (this.readyFor(sheet, dir)) return true;
      if (!press) this.waiting = { dir, timer: setTimeout(() => this.turnWaiting(), BOARD_CAP) };
      return false;
    };
    this.ctrl.mayLift = (sheet) => this.mayLift(sheet);
    this.ctrl.onPull = () => opts.onPull?.();

    this.input = new BookInput(c, this.ctrl, { wake: () => this.wake(), committed: () => this.committed() });
    this.off.push(() => this.input.dispose());
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(c);
    // the canvas covers the screen: a new screen size moves it even when the container keeps its size
    const relayout = () => this.layout();
    window.addEventListener('resize', relayout);
    this.off.push(() => window.removeEventListener('resize', relayout));
    const online = () => this.restartRetries(0);
    window.addEventListener('online', online);
    this.off.push(() => {
      window.removeEventListener('online', online);
      this.stopRetries();
    });
    const zoom = () => {
      c.style.touchAction = touchAction();
      if (zoomed()) this.input.hover(null);
      this.redrawForZoom();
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
    this.stage.back = !!back;
    this.order.lastBack = lastBack;
    // the Pages shown at `index` and those a Turn either way shows: the Cover and first Spread on an Opening, so the
    // Cover Turns without waiting for the rest (#241)
    const at = this.order.imageAt(index, pages.length);
    const near = (i: number) => Math.abs(i - at) <= 2 || (i === lastBack && at + 2 >= pages.length);
    const id = ++this.loadId;
    this.opening = true;
    this.loading = true;
    this.openIndex = index;
    this.stopRetries();
    try {
      // a later Page drawn as it comes in, not while the first textures are made one a frame
      await this.textures.load(back ? [...pages, back] : pages, this.shownSizes(), {
        first: near,
        onLate: (i) => {
          if (this.opening) return;
          this.draw();
          this.scheduleRetry();
          // after a quick way there, a Page near the one shown may come in only now (`prepareNearby` found nothing to make): made
          // ready for the next Turn, or the Back cover would not open while the Page under it is missing (#456)
          const at = this.imageShown;
          if (this.detail === 1 && ((i >= at - 3 && i < at + 3) || (i === this.order.pages && at >= i - 3)))
            void this.prepareImages(i, i + 1);
        },
        last: (i) => i === pages.length,
        blurs,
      });
      if (id !== this.loadId) return; // a later setPages started meanwhile: it opens the Book (#354)
      this.loading = false;
      if (this.disposed) return; // closed while its Pages loaded: its WebGL context is gone (#210)
      this.ctrl.reset(this.sheetCount, this.within(this.openIndex));
      if (!(await this.prepareImages(at - 1, at + 3, at)) || id !== this.loadId) return;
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
    this.drawing.inBoard = !full;
    this.stage.first = full ? 1 : 0;
    this.textures.placing =
      full &&
      ((i) => {
        const fit = this.measure()?.places.fit;
        return placingOf(full, i, { w: fit?.pageW ?? 1, h: fit?.h ?? 1 });
      });
  }

  /** `index` Sheets turned, or the nearest a Visitor can turn to. */
  private within(index: number): number {
    return Math.max(this.ctrl.least, Math.min(index, this.sheetCount));
  }

  /** A Page's, the Cover's and the Back cover's width / height, the original images': applied at the next layout. */
  setAspect(aspect: number, coverAspect?: number, backAspect?: number): void {
    this.aspect = aspect;
    this.coverAspect = coverAspect;
    this.backAspect = backAspect;
  }

  /** One Page shown or a Spread, and whether with reduced motion: lays the Book out anew, closed on its Cover. */
  setLayout(layout: Layout, reducedMotion: boolean): void {
    this.stage.layout = layout;
    this.stage.reducedMotion = reducedMotion;
    this.ctrl.reset(this.sheetCount, this.within(0));
    this.textures.dispose();
    this.layout();
    this.wake();
  }

  private get spread(): boolean {
    return isSpread(this.stage);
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
        this.input.hoverAgain();
      }),
    );
  }

  /**
   * Whether all a new Turn of Sheet `sheet` shows is in: for the last Page's, the end card under it; for the back Board's,
   * also the Back cover and the last Pages. A closed Cover never waits: what it shows is loaded first (`setPages`).
   */
  private readyFor(sheet: number, dir: 1 | -1): boolean {
    if (this.ctrl.isBack(sheet)) return this.boardReady;
    return this.endReady || dir < 0 || sheet === 0 || sheet !== this.order.lastPaper;
  }

  /** The Sheet a waiting Turn is of. */
  private sheetToTurn(dir: 1 | -1): [sheet: number, dir: 1 | -1] {
    return [dir > 0 ? this.ctrl.index : this.ctrl.index - 1, dir];
  }

  private get boardReady(): boolean {
    // zoomed in, textures are made only as they show (`prepareNearby`)
    const end = this.order.pages;
    const made = [end - 2, end - 1, end, ...this.order.endpaper(end)].every((i) => i < 0 || this.textures.has(i));
    return this.endReady && (this.detail > 1 || made);
  }

  private stopWaiting(): void {
    clearTimeout(this.waiting?.timer);
    this.waiting = undefined;
  }

  /** Makes the back Board's Turn that was asked for; `ifReady`: only when its pictures are in. */
  private turnWaiting(ifReady = false): void {
    const wish = this.waiting;
    if (!wish || this.disposed || (ifReady && !this.readyFor(...this.sheetToTurn(wish.dir)))) return;
    const may = this.ctrl.mayTurn;
    this.stopWaiting();
    this.ctrl.mayTurn = undefined;
    if (wish.dir > 0) this.next();
    else this.prev();
    this.ctrl.mayTurn = may;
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
    if (this.loading || this.opening || this.paused || this.stage.reducedMotion || zoomed()) return false;
    const [front, back] = [this.order.front(sheet), this.order.back(sheet)];
    const shows = [front, back, this.order.front(sheet + 1), sheet > 0 ? this.order.back(sheet - 1) : -1];
    return this.readyFor(sheet, 1) && shows.every((i) => i < 0 || i >= this.order.pages || this.textures.has(i));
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
    // the same place after `setLayout` (reduced motion switched), which dropped every texture: a closed Back cover would
    // not open under a drag until the Pages next to it are made again (#456)
    if (this.lastIndex === told && !this.opening) this.prepareNearby();
  }

  /** The number of Sheets, the back Board included. */
  get sheetCount(): number {
    return this.order.sheets;
  }

  /** The Board's colours and bands (`BookDrawing.setBoard`). */
  setBoard(...board: Parameters<BookDrawing['setBoard']>): void {
    this.drawing.setBoard(...board);
    this.draw();
  }

  /** Start the on-demand loop (it stops by itself when nothing moves). */
  wake(): void {
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /**
   * The textures of images `from` to `to` (not included) and of the `endpaper` of a Book at `at`: drawn off the main
   * thread, then uploaded one a frame while no Turn moves, or they would cost the Opening (#254) or a Turn (#285)
   * frames. False when the viewer closed meanwhile.
   */
  private async prepareImages(from: number, to: number, at = from): Promise<boolean> {
    const pages = this.order.endpaper(at).filter((i) => i < from || i >= to);
    for (let i = Math.max(0, from); i < Math.min(this.textures.count, to); i++) pages.push(i);
    await Promise.all(pages.map((i) => this.textures.prepare(i, ...this.textureSize(i))));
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
    if (!this.disposed) this.input.hoverAgain();
    return !this.disposed;
  }

  /**
   * The first textures are still being made (`setPages`): a frame drawn now would make them itself, on the main thread,
   * ~100 ms in the middle of the Opening's zoom when the Pages are in at once (#425). Not in a Turn already asked for.
   */
  private get waitsForFirst(): boolean {
    return this.opening && !this.moving;
  }

  /** A Sheet moves, or is held. */
  private get moving(): boolean {
    return this.ctrl.animating;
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
  private shownSizes(): (i: number) => number {
    let places: Places | undefined;
    return (i) => {
      places ??= this.measure()?.places;
      if (!places) return 0;
      if (this.full) {
        const { w, h } = this.full.place(i, { w: places.fit.pageW, h: places.fit.h });
        return Math.max(w, h);
      }
      const closed = i === 0 ? places.front : this.stage.back && i === this.textures.last ? places.back : null;
      return closed ? Math.max(closed.large.w, closed.large.h) : places.fit.pageLong;
    };
  }

  /** The size a Page's texture has, and whether its image fills it: the Cover (0) and the Back cover fill their Boards. */
  private textureSize(page: number): TextureSize {
    const { coverPx, backPx, pagePx, dpr } = this.view;
    const back = !!this.stage.back && page === this.order.pages;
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
  private redrawForZoom(): void {
    clearTimeout(this.zoomTimer);
    this.zoomTimer = setTimeout(() => {
      if (this.disposed) return;
      if (this.opening || this.moving) return this.redrawForZoom();
      const { w, h } = this.screen();
      const dpr = Math.min(window.devicePixelRatio || 1, DEFAULTS.dprCap);
      const scale = zoomed() ? window.visualViewport!.scale : 1;
      const detail = detailAt(scale, w, h, dpr, this.renderer.capabilities.maxTextureSize);
      // a little more or less zoom is not worth new textures
      if (detail === this.detail || (detail > 1 && Math.abs(detail / this.detail - 1) < 0.1)) return;
      this.detail = detail;
      this.layout();
      this.prepareNearby();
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

  /** The image the Book is open at: right of the spine once all in flight has landed. */
  private get imageShown(): number {
    return this.order.imageAt(this.ctrl.index);
  }

  /** Which Pages show, or are one Turn away, with the Book at image `at`. */
  private inSight(at: number): (i: number) => boolean {
    const end = this.order.endpaper(at);
    return (i) => Math.abs(i - at) <= 1 || end.includes(i);
  }

  /** The Pages the next Turn either way shows are made ahead; zoomed in, their textures are too large to keep several. */
  private prepareNearby(): void {
    const at = this.imageShown;
    if (this.full) {
      // as large as a phone's screen each, and its memory is small: a Turn or two either way
      const step = this.spread ? 2 : 1;
      const near = (i: number) => (i > at - 2 * step && i <= at + 2 * step) || this.order.endpaper(at).includes(i);
      if (this.detail > 1) return this.textures.keep(this.inSight(at));
      void this.prepareImages(at - 2 * step + 1, at + 2 * step + 1, at).then(
        (open) => open && at === this.imageShown && !this.moving && this.textures.keep(near),
      );
    } else if (this.detail === 1) void this.prepareImages(at - 3, at + 3, at);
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
    this.laidOut = false; // draw() is a no-op from now on, for an image upgrade that lands late
    this.drawing.dispose();
    this.reportTurning(false);
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // free the context now: React Strict Mode mounts twice
    this.canvas.remove();
    this.camera.dispose();
  }

  // ---------- layout ----------

  /** Where the Book lies in the container, in CSS px (`bookPlaces`); null while the container has no size. */
  private measure() {
    const c = this.opts.container;
    const { width, height } = c.getBoundingClientRect();
    if (width < 1 || height < 1) return null;
    const { spread } = this;
    const box: Box = { w: width, h: height, room: this.opts.room?.(c) };
    const { coverAspect, backAspect } = this;
    const places = this.full
      ? fullPlaces(box, spread)
      : bookPlaces({ aspect: this.aspect, coverAspect, backAspect }, box, spread);
    return { spread, places };
  }

  layout(): void {
    const m = this.measure();
    if (!m) return;
    const { spread, places } = m;
    const { w, h, x: ox, y: oy, pageW: pageCssW, board: boardCss } = places.fit;
    this.laidOut = w > 0;
    // The canvas covers the screen, so a lifted Sheet is drawn over whatever is round the Book, up to the screen edges
    // (#70); at rest everything outside the Page stays transparent. It starts a whole number of px up and left of the
    // container, so the Page lands on the same device pixels as in a canvas of the container's size.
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
    v.dpr = Math.min(window.devicePixelRatio || 1, DEFAULTS.dprCap) * this.detail;
    // only when they change: each call makes the canvas a new drawing buffer (~10 ms for a screen, #254)
    const size = this.renderer.getSize(new Vector2());
    if (this.renderer.getPixelRatio() !== v.dpr || size.x !== screenW || size.y !== screenH) {
      this.renderer.setPixelRatio(v.dpr);
      this.renderer.setSize(screenW, screenH, false);
    }
    const pageH = h / pageCssW;
    v.pagePx = [Math.round(pageCssW * v.dpr), Math.round(h * v.dpr)];
    // a texture as large as the closed Cover; as it Turns and shrinks, its mip levels serve
    const px = ({ w, h }: Rect): [number, number] => {
      const dpr = this.coverDpr(v.dpr);
      return [Math.round(w * dpr), Math.round(h * dpr)];
    };
    v.coverPx = px(places.front.large);
    v.backPx = px(places.back.large);
    const board = boardCss / pageCssW;
    const coverW = places.front.flat.w / pageCssW;
    const backW = places.back.flat.w / pageCssW;
    const changed =
      Math.abs(pageH - v.pageH) > 1e-9 ||
      Math.abs(board - v.board) > 1e-9 ||
      Math.abs(coverW - v.coverW) > 1e-9 ||
      Math.abs(backW - v.backW) > 1e-9 ||
      !this.drawing.shaped;
    Object.assign(v, { pageH, board, coverW, backW, px: 1 / pageCssW });
    Object.assign(this.stage, { pageH, board, coverW, backW });
    if (changed) {
      this.ctrl.dropLifts(); // posed on the Page's old shape
      this.drawing.reshape();
    }
    this.camera.place(places, spread, { left, top, w: screenW, h: screenH });
    this.camera.aim(this.ctrl.closed());
    this.opts.onLayout?.({ x: spread ? ox + pageCssW : ox, y: oy, w: pageCssW, h });
    this.draw();
    this.upgrade();
  }

  /** Larger copies where the Book needs them; zoomed in, only of the Pages in sight. `retry`: this Page's failed picture. */
  private upgrade(retry?: number): void {
    const at = this.imageShown;
    const which = retry !== undefined ? (i: number) => i === retry : this.detail === 1 ? undefined : this.inSight(at);
    const long = this.shownSizes();
    void this.textures
      .upgrade({
        longCss: (i) => long(i) * this.detail,
        size: (i) => this.textureSize(i),
        still: () => this.stillFrame(),
        which,
        retry: retry !== undefined,
      })
      .then((changed) => {
        this.scheduleRetry();
        if (!changed) return;
        if (this.disposed) return this.textures.dispose();
        this.draw();
        if (!this.opening) this.prepareNearby(); // uploaded now, not in a Turn
      });
  }

  /** While Pages miss their picture, asks for it again in a while, with nothing moving; each comes in by itself. */
  private scheduleRetry(wait = RETRY_AFTER[this.retries]): void {
    if (this.disposed || this.retryTimer || wait === undefined || !this.textures.failed.length) return;
    this.retryTimer = setTimeout(async () => {
      if (!(await this.stillFrame())) return;
      this.retryTimer = undefined;
      // zoomed in, pictures are large: only those in sight, and with none there this was no try
      const seen = this.detail === 1 ? () => true : this.inSight(this.imageShown);
      const pages = this.textures.failed.filter(seen);
      if (!pages.length) return this.scheduleRetry();
      this.retries++;
      for (const i of pages) this.upgrade(i);
    }, wait * 1000);
  }

  /** The waits start over: the browser is online again, or the Visitor turned to another Page. */
  private restartRetries(wait?: number): void {
    this.stopRetries();
    this.scheduleRetry(wait);
  }

  private stopRetries(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
    this.retries = 0;
  }

  // ---------- render ----------

  draw(): void {
    if (!this.laidOut || !this.primed || this.waitsForFirst) return;
    this.camera.aim(this.ctrl.closed());
    this.drawing.draw(this.camera.zoom);
    this.moveEnd(this.ctrl.closing);
    this.reportTurning();
  }

  /**
   * The end card lies on the back Board's inside: the host turns and zooms its element with it, seen by the canvas's
   * camera. While the Book closes on its Cover the card is under the Pages, and could show beside a larger Book: hidden
   * then, but not where the last Page Turns before the Cover has settled (quick presses), as nothing else lies there.
   */
  private moveEnd(closing: number): void {
    const angle = boardAngle(closing);
    const { front } = this.ctrl.closed();
    const bare = this.ctrl.underSheets().right > this.order.lastPaper; // no Page over it but one that Turns
    const turns = (closing > 0 && closing < 1) || (front > 0 && bare);
    const transform = turns ? this.camera.turned(angle) : '';
    const hidden = angle >= Math.PI / 2 || (!!this.opts.room && front > 0 && !bare);
    if (transform === this.endPose.transform && hidden === this.endPose.hidden) return;
    this.endPose = { transform, hidden };
    this.opts.onEndMove?.(this.endPose);
  }

  private reportTurning(now = this.ctrl.turning): void {
    if (this.lifted !== this.ctrl.lifted) {
      this.lifted = this.ctrl.lifted;
      this.opts.container.toggleAttribute('data-lifted', this.lifted);
    }
    if (now === this.turning) return;
    this.turning = now;
    if (!now) this.input.showHand(); // the Book may have opened, or closed, under a mouse that lies still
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
    if (this.moving) this.wake();
    else this.lastT = 0;
  }

  /**
   * A Turn counts when committed: report it now, not after the next frame draws (slow in software WebGL). Not before the
   * first report, which waits for a drawn frame (#68).
   */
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
    if (!this.opening) this.prepareNearby();
    this.restartRetries();
    if (this.detail > 1) this.upgrade();
  }
}
