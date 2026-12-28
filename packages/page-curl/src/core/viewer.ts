// The viewer: a Book on a canvas whose Pages Turn. It lays the Book out, says which pictures it needs, and draws a frame
// only while something moves. Input, camera, drawing and the Turns themselves are in files of their own. No framework
// here: the React component is a thin host around it.

import { Vector2, type WebGLRenderer } from 'three';
import { BookCamera } from './book-camera';
import { BookDrawing } from './book-drawing';
import { BookInput } from './book-input';
import { BookOrder } from './book-order';
import { HINT_UP, hintLift } from './corners';
import { EndCard } from './end-card';
import { bookPlaces, fullPlaces, type Box, type Places, type Rect } from './frame';
import { placingOf, type Full } from './full';
import { TurnController, type VerticalDrag } from './gesture';
import { pixelRatio, prime, takeRenderer } from './gpu-setup';
import { boardAngle } from './math';
import type { PageSource } from './pick';
import { isSpread, type Layout, type Stage } from './stage';
import { PageTextures, type TextureSpec } from './textures';
import { turnSwipe } from './wheel';
import { onZoom, touchAction, zoomed } from './zoom';

export type ViewerOptions = {
  /** The viewer fills this element; its size is the host's job. */
  container: HTMLElement;
  /** The End card, in the container: the viewer places it under the canvas and shows it with the Book. */
  end: HTMLElement;
  /**
   * The part of the screen a closed Book fills (`Box`'s `room`), measured from the top left corner of the container it is
   * given; asked at every layout. Without it a closed Book keeps the open one's size.
   */
  room?(container: HTMLElement): Rect | undefined;
  /** The Book opened last (`open`) is drawn. */
  onReady?(): void;
  /** The number of Sheets turned: told as a Book shows, then as each Turn is committed, not when it lands. */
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

/** A Book, and how it is shown. */
export type ViewerBook = {
  /** The Page images in order, the Cover first. */
  pages: PageSource[];
  /** The Back cover's image: with one, the Book closes on it after the End card. */
  back?: PageSource;
  /**
   * The Page that the last Sheet of a Spread Book has on its back when the Pages leave that empty; without it the back
   * shows the last Page through the paper.
   */
  lastBack?: number;
  /** A tiny copy of each Page, and of the Back cover after them: it stands in while the picture is not in, or failed. */
  blurs?: string[];
  /**
   * The width / height of a Page, the Cover and the Back cover: the original images', never a copy's, which is rounded to
   * whole px and could place the Book a px apart from the host's still image.
   */
  aspect: number;
  coverAspect?: number;
  backAspect?: number;
  layout: Layout;
  /** The Pages fill the container, each laid as this says, with no Board. */
  full?: Full;
  reducedMotion?: boolean;
};

/** A closed Cover has at most so many texture px per CSS px: its copy has no more, and a phone's memory is small. */
const COVER_DPR = 2;

export class Viewer {
  private readonly opts: ViewerOptions;
  readonly renderer: WebGLRenderer;
  readonly camera: BookCamera;
  private readonly canvas: HTMLCanvasElement;
  private readonly end: EndCard;
  private readonly textures: PageTextures;
  private readonly stage: Stage;
  private readonly order: BookOrder;
  private readonly ctrl: TurnController;
  private readonly drawing: BookDrawing;
  private readonly input: BookInput;
  private readonly off: (() => void)[] = [];
  private book: ViewerBook | undefined;
  /** Where the Book lies in the container; none until that has a size. */
  private places: Places | undefined;
  private raf = 0;
  private lastT = 0;
  /** Its shader programs are ready (`prime`): until then nothing is drawn. */
  private primed = false;
  /** The Book is not shown yet: its first pictures are on their way. */
  private opening = true;
  /** The host moves something over the Book (`setPaused`). */
  private paused = false;
  private disposed = false;
  /** What the host was last told. */
  private toldIndex: number | undefined;
  private toldTurning = false;

  constructor(opts: ViewerOptions) {
    this.opts = opts;
    const c = opts.container;
    if (getComputedStyle(c).position === 'static') c.style.position = 'relative';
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
    this.end = new EndCard(opts.end);
    this.camera = new BookCamera(c, !!opts.room);
    this.textures = new PageTextures(this.renderer, () => this.wake());

    this.stage = {
      layout: 'single',
      pageH: 1,
      nSheets: 0,
      project: (cx, cy, h, closed) => this.camera.project(cx, cy, h, closed),
    };
    this.order = new BookOrder(this.stage, this.textures);
    this.ctrl = new TurnController(this.stage, opts.onVerticalDrag && ((d) => opts.onVerticalDrag?.(d)));
    this.ctrl.swipe = turnSwipe;
    this.ctrl.mayLift = () => !this.opening && !this.paused && !this.stage.reducedMotion && !zoomed();
    this.ctrl.onPull = () => opts.onPull?.();
    this.drawing = new BookDrawing({
      renderer: this.renderer,
      camera: this.camera.lens,
      ctrl: this.ctrl,
      order: this.order,
      tex: (i) => this.textures.get(i),
    });
    this.input = new BookInput(c, this.ctrl, { wake: () => this.wake(), committed: () => this.committed() });
    this.off.push(() => this.input.dispose());
    this.listen();

    void prime(this.renderer).then(() => {
      this.primed = true;
      this.wake();
    });
  }

  private listen(): void {
    const c = this.opts.container;
    const relayout = () => this.layout();
    const resize = new ResizeObserver(relayout);
    resize.observe(c);
    this.off.push(() => resize.disconnect());
    const onWindow = (type: 'resize' | 'online', listener: () => void) => {
      window.addEventListener(type, listener);
      this.off.push(() => window.removeEventListener(type, listener));
    };
    onWindow('resize', relayout); // the canvas covers the screen: it changes even when the container keeps its size
    onWindow('online', () => this.wantPages()); // the pictures that failed
    // the browser took the GPU's memory back (a tab long in the background): the Book opens anew from its kept pictures
    const restored = () => this.book && this.open(this.book, this.ctrl.index);
    this.canvas.addEventListener('webglcontextrestored', restored);
    this.off.push(() => this.canvas.removeEventListener('webglcontextrestored', restored));
    // horizontal drags Turn Pages, vertical drags go to the host; two fingers are the browser's, to zoom
    const zoom = () => {
      c.style.touchAction = touchAction();
      if (zoomed()) this.input.hover(null);
    };
    zoom();
    this.off.push(onZoom(zoom));
  }

  dispose(): void {
    if (this.ctrl.pointer) this.ctrl.cancel(this.ctrl.pointer.id); // or the host waits for the drag's end for good
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.end.show(false);
    this.textures.dispose();
    this.drawing.dispose();
    this.reportTurning(false);
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // free the context now: React Strict Mode mounts twice
    this.canvas.remove();
    this.camera.dispose();
  }

  // ---------- public API ----------

  /**
   * Opens a Book with `index` Sheets turned, in place of the one before, which is gone at once. It shows, and `onReady`
   * says so, as soon as its first pictures are in, or a Turn is asked for.
   */
  open(book: ViewerBook, index: number): void {
    const { pages, back, lastBack, blurs, full, layout, reducedMotion } = book;
    this.book = book;
    this.places = undefined;
    this.opening = true;
    this.toldIndex = undefined;
    this.renderer.clear();
    this.end.show(false);
    this.textures.open(back ? [...pages, back] : pages, blurs);
    this.order.lastBack = lastBack;
    Object.assign(this.stage, { layout, reducedMotion, back: !!back, first: full ? 1 : 0 });
    this.ctrl.reset(this.sheetCount, this.within(index));
    this.reportTurning();
    this.layout();
  }

  /** Jump to a position without animation. */
  goTo(index: number): void {
    const to = this.within(index);
    if (to === this.ctrl.index) return;
    this.ctrl.reset(this.sheetCount, to);
    this.refresh();
    this.wantPages();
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
   * The right Page's lower corner lifts by itself and lies down again: a hint that it can be pulled. It is no Turn:
   * nothing is reported, and whatever the Visitor does takes the Page over. False when it cannot now, as a Sheet moves;
   * true also when a corner is up already, under the mouse.
   */
  lift(): boolean {
    if (this.ctrl.lifted) return true;
    if (!this.ctrl.lift({ dir: 1, top: false }, hintLift(!!this.book?.full, this.stage.pageH), HINT_UP)) return false;
    this.wake();
    return true;
  }

  /** The Board's colours and bands (`BookDrawing.setBoard`). */
  setBoard(...board: Parameters<BookDrawing['setBoard']>): void {
    this.drawing.setBoard(...board);
    this.draw();
  }

  /** The host moves something over the Book, or hides it for a motion: no corner lifts and no picture is swapped meanwhile. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.ctrl.dropLifts();
    this.refresh();
    this.wake();
  }

  /** The number of Sheets, the back Board included. */
  get sheetCount(): number {
    return this.order.sheets;
  }

  /** `index` Sheets turned, or the nearest a Visitor can turn to. */
  private within(index: number): number {
    return Math.max(this.ctrl.least, Math.min(index, this.sheetCount));
  }

  // ---------- pictures ----------

  /** Asks for the textures: to open, of what shows first, then of every Page. One that failed is tried again. */
  private wantPages(): void {
    const { places } = this;
    const { index } = this.ctrl;
    const pages = this.opening ? this.order.opening(index) : this.order.all(index);
    if (places) this.textures.want(pages, (i) => this.textureOf(i, places));
  }

  /** How image `i` is drawn: the Cover and the Back cover as large as they are closed; their mip levels serve the rest. */
  private textureOf(i: number, { fit, front, back }: Places): TextureSpec {
    const { full } = this.book!;
    const isBack = !!this.stage.back && i === this.order.pages;
    const board = full ? undefined : i === 0 ? front.large : isBack ? back.large : undefined;
    const { w, h } = board ?? { w: fit.pageW, h: fit.h };
    const picture = full?.place(i, { w, h }) ?? { w, h };
    const dpr = board ? Math.min(pixelRatio(), COVER_DPR) : pixelRatio();
    return {
      w: Math.round(w * dpr),
      h: Math.round(h * dpr),
      dpr,
      longCss: Math.max(picture.w, picture.h),
      fill: !!board,
      placing: full && placingOf(full, i, { w, h }),
    };
  }

  // ---------- layout ----------

  /** The canvas in CSS px: the screen and a px over. Some browsers count a zoomed window's size smaller than it is. */
  private screen(): { w: number; h: number } {
    const page = zoomed() ? document.documentElement : undefined;
    // a phone's Page reaches past the window, under the browser's bars
    const own = this.book?.full ? this.opts.container : undefined;
    return {
      w: Math.max(window.innerWidth, page?.clientWidth ?? 0, own?.clientWidth ?? 0) + 1,
      h: Math.max(window.innerHeight, page?.clientHeight ?? 0, own?.clientHeight ?? 0) + 1,
    };
  }

  layout(): void {
    const { container, room } = this.opts;
    const rect = container.getBoundingClientRect();
    if (!this.book || rect.width < 1 || rect.height < 1) return;
    const { full } = this.book;
    const spread = isSpread(this.stage);
    const box: Box = { w: rect.width, h: rect.height, room: room?.(container) };
    const places = full ? fullPlaces(box, spread) : bookPlaces(this.book, box, spread);
    this.places = places;
    // The canvas covers the screen, so a lifted Sheet is drawn over whatever is round the Book, up to the screen edges;
    // at rest everything outside the Page stays transparent. It starts a whole number of px up and left of the
    // container, so the Page lands on the same device pixels as in a canvas of the container's size.
    // A phone's Page is the screen, and moves with the page: scrolled or zoomed in, the canvas stays on it.
    const [left, top] = full ? [0, 0] : [Math.ceil(rect.left), Math.ceil(rect.top)];
    this.sizeCanvas(left, top);
    this.shapeBook(places);
    this.camera.place(places, spread, { left, top, ...this.screen() });
    const { x, y, pageW, h } = places.fit;
    this.end.place({ x: spread ? x + pageW : x, y, w: pageW, h });
    this.draw();
    this.wantPages();
    this.wake();
  }

  private sizeCanvas(left: number, top: number): void {
    const { w, h } = this.screen();
    Object.assign(this.canvas.style, { left: `${-left}px`, top: `${-top}px`, width: `${w}px`, height: `${h}px` });
    // only when they change: each call makes the canvas a new drawing buffer (~10 ms for a screen)
    const size = this.renderer.getSize(new Vector2());
    if (this.renderer.getPixelRatio() === pixelRatio() && size.x === w && size.y === h) return;
    this.renderer.setPixelRatio(pixelRatio());
    this.renderer.setSize(w, h, false);
  }

  private shapeBook({ fit, front, back }: Places): void {
    const shape = {
      pageH: fit.h / fit.pageW,
      board: fit.board / fit.pageW,
      coverW: front.flat.w / fit.pageW,
      backW: back.flat.w / fit.pageW,
    };
    Object.assign(this.stage, shape);
    const reshaped = this.drawing.reshape({ ...shape, px: 1 / fit.pageW, inBoard: !this.book!.full });
    if (reshaped) this.ctrl.dropLifts(); // posed on the Page's old shape
  }

  // ---------- render ----------

  draw(): void {
    if (this.opening || !this.places) return;
    this.camera.aim(this.ctrl.closed());
    this.drawing.draw(this.camera.zoom);
    this.layEnd();
  }

  /**
   * The End card Turns with the back Board, seen by the canvas's camera. While the Book closes on its Cover the card is
   * under the Pages, and could show beside a larger Book: covered then, but not where the last Page Turns before the Cover
   * has settled (quick presses), as nothing else lies there.
   */
  private layEnd(): void {
    const { closing } = this.ctrl;
    const angle = boardAngle(closing);
    const { front } = this.ctrl.closed();
    const bare = this.ctrl.underSheets().right > this.order.lastPaper; // no Page over it but one that Turns
    const turns = (closing > 0 && closing < 1) || (front > 0 && bare);
    const covered = angle >= Math.PI / 2 || (!!this.opts.room && front > 0 && !bare);
    this.end.lie(turns ? this.camera.turned(angle) : '', covered);
  }

  /** Its first pictures are in, or a Turn does not wait for them: the Book shows, and the other pictures load. */
  private show(): void {
    this.opening = false;
    this.end.show(true);
    this.wantPages();
    this.refresh();
    this.opts.onReady?.();
  }

  // ---------- loop (on demand) ----------

  /** Starts the loop, which stops by itself when nothing moves and no picture waits. */
  wake(): void {
    if (!this.raf && !this.disposed) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private frame(now: number): void {
    this.raf = 0;
    if (!this.primed || !this.places) return; // `prime` and `layout` wake it
    // real time, so slow frames do not play a Turn in slow motion (the spring substeps, any dt is stable);
    // capped for a frame after a hidden tab
    const dt = this.lastT ? Math.min((now - this.lastT) / 1000, 1) : 1 / 60;
    this.lastT = now;
    this.ctrl.tick(dt);
    if (this.opening && (this.ctrl.turning || this.ready())) this.show();
    else this.refresh();
    const took = this.takePicture();
    if (!this.ctrl.animating) this.lastT = 0;
    if (this.ctrl.animating || took) this.wake();
  }

  /** What shows first is on the GPU, or failed. */
  private ready(): boolean {
    return this.order.opening(this.ctrl.index).every((i) => this.textures.settled(i));
  }

  /**
   * One picture a frame goes to the GPU, a few ms: while a Page moves only one that can soon be seen, so a Turn stays
   * smooth and quick ones still show sharp Pages. False when none waits.
   */
  private takePicture(): boolean {
    if (this.paused && !this.opening) return false;
    return this.textures.uploadOne(this.ctrl.animating ? this.order.near(this.ctrl.index) : undefined);
  }

  // ---------- what the host is told ----------

  /** Shows the Book as it lies now, on the canvas and to the host. */
  private refresh(): void {
    this.draw();
    this.committed();
  }

  /** A Turn counts when it is committed: told now, not after the next frame draws. Nothing before the Book shows. */
  private committed(): void {
    if (this.opening) return;
    this.reportTurning(); // first, so the host hides its own picture in the same render
    const { index } = this.ctrl;
    if (index === this.toldIndex) return;
    this.toldIndex = index;
    this.opts.onPageChange?.(index);
    this.wantPages();
  }

  private reportTurning(turning = this.ctrl.turning): void {
    this.opts.container.toggleAttribute('data-lifted', this.ctrl.lifted);
    if (turning === this.toldTurning) return;
    this.toldTurning = turning;
    if (!turning) this.input.showHand(); // the Book may have opened, or closed, under a mouse that lies still
    this.opts.onTurning?.(turning);
  }
}
