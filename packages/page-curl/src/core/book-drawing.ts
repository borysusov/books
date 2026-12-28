// Draws the Book: the Pages that lie underneath, then every Sheet in flight on top of them, and a closed Book's Cover or
// Back cover. Everything but the End card, which the host's own element shows through the canvas.

import {
  Color,
  CustomBlending,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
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
import { sheetMesh, underMesh, type U } from './sheet-meshes';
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
  private readonly sheetPool: Mesh<PlaneGeometry, ShaderMaterial>[] = [];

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
    const { pageH: H, board: B, coverW: C, backW: K } = this.shape;
    const sx = DEFAULTS.mesh;
    const sy = Math.max(1, Math.round(DEFAULTS.mesh * H));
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

  private sheetMesh(i: number) {
    while (this.sheetPool.length <= i) {
      this.sheetPool.push(sheetMesh(this.sheetGeo));
    }
    return this.sheetPool[i]!;
  }

  /** `sheet`: the Sheet drawn, or -1 for the Pages underneath. */
  private applyShared(u: U, t: Turn | null, sheet = -1): void {
    const { pageH: H, board: B, coverW: C, backW } = this.shape;
    const { px } = this;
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
    u.uCorner.value.set(cover ? corner[0] : 0, this.inBoard ? corner[1] : 0); // the Board has no edge at the spine: square there
    u.uPx.value = px;
    setLook(u, this.renderer);
    u.uSpine.value = cover ? COVER_SPINE * px : 0;
    u.uBoard.value.copy(back ? this.rightColour : this.boardColour);
    u.uSpineColour.value.copy(this.spineBand?.colour ?? this.boardColour);
    u.uSpineW.value = (this.spineBand?.width ?? 0) * C; // page widths from the spine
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
    const p = DEFAULTS;
    const turns = [...this.ctrl.turns].sort((a, b) => b.sheet - a.sheet);
    const { left, right } = this.ctrl.underSheets();
    const n = this.order.sheets;
    const spread = isSpread(this.ctrl.stage);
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
    const rt = below < n ? this.tex(this.order.front(below)) : null;
    ur.uTex.value = rt;
    ur.uHasTex.value = rt ? 1 : 0;
    // not before the Pages are in: the closed Book's Cover shows under the canvas; nor once the back Board has left it
    ur.uFrame.value = this.inBoard && n > 0 && (!this.ctrl.stage.back || right < n) ? 1 : 0;
    ur.uPageX.value = 0;

    const ul = this.underLeft.material.uniforms as unknown as U;
    this.applyShared(ul, bottomTurn);
    ul.uActive.value = bottomTurn?.axis ? 1 : 0;
    // the closed Back cover is a Sheet at rest too, over the Page under it
    const closedBack = n > 0 && left === n - 1 && this.ctrl.isBack(left);
    const under = closedBack ? left - 1 : left;
    // a left Sheet with no back Page (the last of an odd count) shows its front see-through, as in flight
    const seeThrough = under >= 0 && this.order.back(under) < 0;
    // where one Page is shown, the turned ones come into view only as the Book moves over: no pop beside it
    this.underLeft.visible = spread || closing > 0;
    ul.uFade.value = spread ? 1 : Math.min(1, 4 * closing);
    const lt =
      this.underLeft.visible && under >= 0
        ? this.tex(seeThrough ? this.order.front(under) : this.order.back(under))
        : null;
    ul.uTex.value = lt;
    ul.uHasTex.value = lt ? 1 : 0;
    ul.uSeeThrough.value = seeThrough ? 1 : 0;
    ul.uFrame.value = this.inBoard && under >= 0 ? 1 : 0; // the Cover's back, once it is turned
    ul.uPageX.value = -1;
    // the same paper as while it Turned (#509); the Cover (Sheet 0) is a Board
    const { paper, backWhite } = !spread && under > 0 ? ONE_PAGE : p;
    ul.uPaper.value.set(...paper);
    ul.uBackWhite.value = backWhite;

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
      u.uFront.value = this.tex(this.order.front(sheet));
      const bp = this.order.back(sheet);
      u.uBack.value = bp >= 0 ? this.tex(bp) : null;
      u.uHasBack.value = bp >= 0 ? 1 : 0;
      // a paper Page where one Page is shown is warm paper (#509); a Board (`uStiff`) and a Spread's Pages keep the params
      const onePage = !spread && u.uStiff.value < 0;
      const { paper, backWhite, selfShadow, highlight } = onePage ? ONE_PAGE : p;
      u.uPaper.value.set(...paper);
      u.uBackWhite.value = backWhite;
      u.uSelfShadow.value = selfShadow;
      u.uHighlight.value = highlight;
      r.clearDepth();
      r.render(m, this.camera);
    });
  }
}
