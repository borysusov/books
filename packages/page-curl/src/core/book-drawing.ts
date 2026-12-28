// Draws the Book: the Pages that lie underneath, then every Sheet in flight on top of them, and a closed Book's Cover or
// Back cover. Everything but the End card, which the host's own element shows through the canvas.

import {
  Color,
  CustomBlending,
  NormalBlending,
  PlaneGeometry,
  Scene,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { BookOrder } from './book-order';
import { DEFAULTS, ONE_PAGE } from './config';
import { COVER_CORNERS, COVER_SPINE, type Zoom } from './frame';
import type { TurnController, Turn } from './gesture';
import { setLook } from './look-textures';
import { boardAngle } from './math';
import { sheetMesh, underMesh, uniformsOf, type SheetMesh, type Uniforms } from './sheet-meshes';
import { isSpread } from './stage';

/** The band printed on the Back cover: its width, a share of the Back cover's, and its side; `right` is the spine's. */
export type BackBand = { width: number; side: 'left' | 'right' };

/** The Book's sizes in Page widths: a Page's height, the Board's edge round it, the two Covers' widths, one CSS px. */
export type BookShape = { pageH: number; board: number; coverW: number; backW: number; px: number };

type Parts = {
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  ctrl: TurnController;
  order: BookOrder;
  /** Read at every draw; `reshape` when it changes. */
  shape: Readonly<BookShape>;
  /** Image `i`'s texture; null: none, or not in yet. */
  tex(i: number): Texture | null;
};

export class BookDrawing {
  private readonly renderer: WebGLRenderer;
  private readonly camera: PerspectiveCamera;
  private readonly ctrl: TurnController;
  private readonly order: BookOrder;
  private readonly shape: Readonly<BookShape>;
  private readonly tex: Parts['tex'];
  /** The Book lies in its Board; not a phone's, whose Pages fill the screen. */
  inBoard = true;
  /** One CSS px of the screen, however large the Book is drawn (#426): the look's sizes are in it. */
  private px = 1;
  private readonly underScene = new Scene();
  private readonly underRight = underMesh();
  private readonly underLeft = underMesh();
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
  /** The meshes of the Sheets drawn on top, the lowest first: as many as were ever drawn at once. */
  private readonly sheetPool: SheetMesh[] = [];

  constructor({ renderer, camera, ctrl, order, shape, tex }: Parts) {
    this.renderer = renderer;
    this.camera = camera;
    this.ctrl = ctrl;
    this.order = order;
    this.shape = shape;
    this.tex = tex;
    this.underScene.add(this.underRight, this.underLeft);
  }

  dispose(): void {
    this.sheetGeo.dispose();
    this.coverGeo.dispose();
    this.backGeo.inside.dispose();
    this.backGeo.back.dispose();
    for (const m of [...this.sheetPool, this.underLeft, this.underRight]) {
      m.geometry.dispose();
      m.material.dispose();
    }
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
  }

  /** Whether the meshes have a Book's shape yet (`reshape`). */
  shaped = false;

  /** Makes the meshes anew, of the Book's `shape`. */
  reshape(): void {
    this.shaped = true;
    const { pageH, board, coverW, backW } = this.shape;
    const boardH = pageH + 2 * board; // the Board's outline
    const columns = DEFAULTS.mesh;
    const rows = Math.max(1, Math.round(DEFAULTS.mesh * pageH));
    this.sheetGeo.dispose();
    this.coverGeo.dispose();
    this.backGeo.inside.dispose();
    this.backGeo.back.dispose();
    this.sheetGeo = new PlaneGeometry(1, pageH, columns, rows).translate(0.5, pageH / 2, 0);
    // the front Board: as tall as the Board's outline, its own shape across, from the spine (x = 0)
    this.coverGeo = new PlaneGeometry(coverW, boardH, columns, rows).translate(coverW / 2, pageH / 2, 0);
    const stiff = (w: number) => new PlaneGeometry(w, boardH).translate(w / 2, pageH / 2, 0); // no mesh to bend
    this.backGeo = { inside: stiff(1 + board), back: stiff(backW) };
    for (const m of this.sheetPool) m.geometry = this.sheetGeo;
    // the Pages underneath lie in the Board, the left one mirrored: the Cover's back is as wide as the right Board (#207)
    for (const [m, dir] of [
      [this.underRight, 1],
      [this.underLeft, -1],
    ] as const) {
      m.geometry.dispose();
      m.geometry = new PlaneGeometry(1 + board, boardH).translate((dir * (1 + board)) / 2, pageH / 2, 0);
    }
  }

  private pooledMesh(i: number): SheetMesh {
    while (this.sheetPool.length <= i) {
      this.sheetPool.push(sheetMesh(this.sheetGeo));
    }
    return this.sheetPool[i]!;
  }

  /** What every mesh needs: the Book's sizes and colours, and Turn `t`'s fold. `sheet`: the Sheet drawn, or -1 for the Pages underneath. */
  private applyShared(u: Uniforms, t: Turn | null, sheet = -1): void {
    const { pageH, board, coverW, backW } = this.shape;
    const { px } = this;
    const corner = COVER_CORNERS.map((c) => c * px) as [number, number];
    u.uSize.value.set(1, pageH);
    // the Board's outline with its rounded corners; the Cover's front its own, as on the Shelf (#198)
    const back = sheet >= 0 && this.ctrl.isBack(sheet);
    const cover = sheet === 0 || back;
    const turningBack = !!t && this.ctrl.isBack(t.sheet); // for its shadow
    u.uRect.value.set(1 + board, -board, pageH + board);
    u.uCoverW.value = back || turningBack ? backW : coverW;
    u.uInsideW.value = coverW;
    u.uBackBoard.value = back || turningBack ? 1 : 0;
    u.uCorner.value.set(cover ? corner[0] : 0, this.inBoard ? corner[1] : 0); // the Board has no edge at the spine: square there
    u.uPx.value = px;
    setLook(u, this.renderer);
    u.uSpine.value = cover ? COVER_SPINE * px : 0;
    u.uBoard.value.copy(back ? this.rightColour : this.boardColour);
    u.uSpineColour.value.copy(this.spineBand?.colour ?? this.boardColour);
    u.uSpineW.value = (this.spineBand?.width ?? 0) * coverW; // page widths from the spine
    u.uBackSpineW.value = (this.backBand?.width ?? 0) * backW;
    u.uBackLeft.value = this.backBand?.side === 'left' ? 1 : 0;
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

  /** Draws the Book as it lies now, seen through the camera, which zooms it by `zoom`. */
  draw(zoom: Zoom): void {
    this.px = this.shape.px / zoom.sx;
    const { left, right } = this.ctrl.underSheets();
    const n = this.order.sheets;
    // a closed Cover or Back cover is drawn as a Sheet at rest, as it Turns, over the Page under it
    const onCover = n > 0 && right === 0;
    const onBackCover = n > 0 && left === n - 1 && this.ctrl.isBack(left);

    // the Sheets in flight that lie directly on the left and on the right stack
    const turns = [...this.ctrl.turns].sort((a, b) => a.sheet - b.sheet);
    const [lowest, highest] = [turns[0] ?? null, turns.at(-1) ?? null];

    // the Board's right half shows: not before the Pages are in, as the closed Book's Cover shows under the canvas, nor
    // once the back Board has left it
    const framed = this.inBoard && n > 0 && (!this.ctrl.stage.back || right < n);
    this.layRightPage(onCover ? 1 : right, highest, framed);
    this.layLeftPage(onBackCover ? left - 1 : left, lowest);
    this.renderer.clear();
    this.renderer.render(this.underScene, this.camera);

    const sheets: { sheet: number; turn: Turn | null }[] = [];
    if (onCover) sheets.push({ sheet: 0, turn: null });
    if (onBackCover) sheets.push({ sheet: left, turn: null });
    for (const turn of this.ctrl.drawOrder()) sheets.push({ sheet: turn.sheet, turn });
    sheets.forEach(({ sheet, turn }, i) => this.drawSheet(this.pooledMesh(i), sheet, turn));
  }

  /** The right Page underneath, Sheet `sheet`'s front, with the shadow of Turn `above`; `framed`: in its Board. */
  private layRightPage(sheet: number, above: Turn | null, framed: boolean): void {
    const u = uniformsOf(this.underRight);
    this.applyShared(u, above);
    u.uBoard.value.copy(this.rightColour);
    u.uActive.value = above?.axis ? 1 : 0;
    const page = sheet < this.order.sheets ? this.tex(this.order.front(sheet)) : null;
    u.uTex.value = page;
    u.uHasTex.value = page ? 1 : 0;
    u.uFrame.value = framed ? 1 : 0;
    u.uPageX.value = 0;
  }

  /** The left Page underneath, Sheet `sheet`'s back (-1: none), with the shadow of Turn `above`. */
  private layLeftPage(sheet: number, above: Turn | null): void {
    const u = uniformsOf(this.underLeft);
    const spread = isSpread(this.ctrl.stage);
    const { closing } = this.ctrl;
    this.applyShared(u, above);
    u.uActive.value = above?.axis ? 1 : 0;
    // where one Page is shown, the turned ones come into view only as the Book moves over: no pop beside it
    this.underLeft.visible = spread || closing > 0;
    u.uFade.value = spread ? 1 : Math.min(1, 4 * closing);
    // a Sheet with no back Page (the last of an odd count) shows its front see-through, as in flight
    const seeThrough = sheet >= 0 && this.order.back(sheet) < 0;
    const image = seeThrough ? this.order.front(sheet) : this.order.back(sheet);
    const page = this.underLeft.visible && sheet >= 0 ? this.tex(image) : null;
    u.uTex.value = page;
    u.uHasTex.value = page ? 1 : 0;
    u.uSeeThrough.value = seeThrough ? 1 : 0;
    u.uFrame.value = this.inBoard && sheet >= 0 ? 1 : 0; // the Cover's back, once it is turned
    u.uPageX.value = -1;
    // the same paper as while it Turned (#509); the Cover (Sheet 0) is a Board
    const { paper, backWhite } = !spread && sheet > 0 ? ONE_PAGE : DEFAULTS;
    u.uPaper.value.set(...paper);
    u.uBackWhite.value = backWhite;
  }

  /** Draws Sheet `sheet` over all drawn so far: in flight (`turn`), or a closed Book's Board at rest. */
  private drawSheet(mesh: SheetMesh, sheet: number, turn: Turn | null): void {
    const u = uniformsOf(mesh);
    this.applyShared(u, turn, sheet);
    const stiff = u.uStiff.value >= 0;
    // the back Board's inside has a hole for the end card, drawn under the canvas: nothing below may show in it
    const inside = this.ctrl.isBack(sheet) && u.uStiff.value < Math.PI / 2;
    mesh.material.blending = inside ? CustomBlending : NormalBlending;
    mesh.geometry = this.geometryOf(sheet, inside);
    const back = this.order.back(sheet);
    u.uFront.value = this.tex(this.order.front(sheet));
    u.uBack.value = back >= 0 ? this.tex(back) : null;
    u.uHasBack.value = back >= 0 ? 1 : 0;
    // a paper Page where one Page is shown is warm paper (#509), with a softer bend
    const { paper, backWhite, selfShadow, highlight } = !isSpread(this.ctrl.stage) && !stiff ? ONE_PAGE : DEFAULTS;
    u.uPaper.value.set(...paper);
    u.uBackWhite.value = backWhite;
    u.uSelfShadow.value = selfShadow;
    u.uHighlight.value = highlight;
    this.renderer.clearDepth();
    this.renderer.render(mesh, this.camera);
  }

  /** `inside`: the back Board shows its inside, not the Back cover. */
  private geometryOf(sheet: number, inside: boolean): PlaneGeometry {
    if (sheet === 0) return this.coverGeo;
    if (this.ctrl.isBack(sheet)) return inside ? this.backGeo.inside : this.backGeo.back;
    return this.sheetGeo;
  }
}
