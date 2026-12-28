// A press: where it lands on the Book, and which Sheet it takes, by which point.

import { DEFAULTS, ONE_PAGE } from './config';
import { boardToCatch, grabBoard } from './boards';
import type { Vec2 } from './math';
import { countLeft, firstRight, lastLeft } from './sheets';
import { extent, followsEdge, forwardFrom, isBack, isBoard, leftEdge, onePage, type Stage } from './stage';
import { newTurn, type Book, type Turn, type Was } from './turn';

/** Where a pointer is on the Book. */
export type Hit = {
  /** the point itself, and the Book's nearest one */
  raw: Vec2;
  f: Vec2;
  /** beside the Book */
  outside: boolean;
  /** in the zone by an outer edge from which a Page follows at once */
  edge: boolean;
  /** where a click Turns forward */
  forward: boolean;
};

export function hit(book: Book, cx: number, cy: number): Hit {
  const { stage } = book;
  const { grabZone } = DEFAULTS;
  const raw = stage.project(cx, cy, 0);
  // a closed Book is its Board: as wide, and past the Page above and below
  const shutBack = isBack(stage, lastLeft(book));
  const shut = shutBack ? extent(stage, stage.nSheets - 1) : countLeft(book) === 0 ? extent(stage, 0) : null;
  const left = shut && shutBack ? -shut.w : leftEdge(stage);
  const right = shut && !shutBack ? shut.w : 1;
  const over = shut?.board ?? 0;
  // a touch in the white margin around the page grabs the nearest point of the page
  const f = {
    x: Math.min(Math.max(raw.x, left), right),
    y: Math.min(Math.max(raw.y, -over), stage.pageH + over),
  };
  return {
    raw,
    f,
    outside: f.x !== raw.x || f.y !== raw.y,
    edge: f.x > 1 - grabZone || f.x < left + grabZone,
    forward: f.x >= forwardFrom(stage, shutBack),
  };
}

/**
 * The Sheet a press chooses: the next one, or the last turned one (`forward`, by where it lands), and which way that
 * Turns; and the Turn in flight it catches instead, if any.
 */
export function chooseSheet(book: Book, forward: boolean): { sheet: number; dir: 1 | -1; caught: Turn | undefined } {
  const sheet = forward ? firstRight(book) : lastLeft(book);
  const frozen = book.turns.find((t) => t.target === null);
  const caught = frozen ?? boardToCatch(book, sheet) ?? book.turns.find((t) => t.sheet === sheet);
  return { sheet, dir: forward ? 1 : -1, caught };
}

/**
 * The point by which a press takes a Sheet at rest; with `catchUp` its outer edge, which then eases to the finger (#69). A
 * turned Sheet shows its back: the point under the finger is `f` mirrored across the spine. Where one Page is shown it
 * lies off the screen, and the finger leads its roll (`pose`).
 */
export function grabPoint(stage: Stage, sheet: number, dir: 1 | -1, at: Hit, catchUp: boolean): Vec2 {
  const { f, edge, outside } = at;
  if (isBoard(stage, sheet)) return { x: edge && !outside ? Math.max(Math.abs(f.x), 0.5) : 1, y: f.y };
  if (catchUp || (dir === -1 && onePage(stage, sheet))) return { x: 1, y: f.y };
  return { x: dir * f.x, y: f.y };
}

/** A press takes Sheet `sheet`, at rest until now: it begins its Turn, held by the finger at (cx, cy). */
export function startTurn(
  book: Book,
  { sheet, dir }: Pick<Turn, 'sheet' | 'dir'>,
  at: Hit,
  catchUp: boolean,
  cx: number,
  cy: number,
): Turn {
  const turn = newTurn(sheet, dir, grabPoint(book.stage, sheet, dir, at, catchUp));
  book.turns.push(turn);
  // from the margin the grabbed page point follows the finger's displacement (no jump to the finger)
  if (at.outside || isBoard(book.stage, sheet)) grab(book, turn, at.raw, cx, cy);
  else turn.corrected = true;
  // grabbed on the Book, a Board's edge comes under the finger
  if (!at.outside && isBoard(book.stage, sheet) && followsEdge(book.stage, turn)) turn.board.off = 0;
  return turn;
}

/** Hold a Turn under the pointer, whose way counts from `f` (a paper Page's); returns its target and velocity before. */
export function grab(book: Book, t: Turn, f: Vec2, cx: number, cy: number): Was {
  const was = { target: t.target, v: { ...t.s.v } };
  t.target = null;
  t.s.v = { x: 0, y: 0 };
  if (isBoard(book.stage, t.sheet)) {
    grabBoard(book, t, was.target !== null, cx, cy);
    return was;
  }
  t.corrected = false;
  t.anchorP = { ...t.s.x };
  t.anchorF = f;
  return was;
}

/** Whether a press at `f` takes Sheet `sheet` by its tip: of one whose corner is up (`up`), only by that corner. */
export function takesTip(stage: Stage, f: Vec2, sheet: number, up: Turn | null): boolean {
  const H = stage.pageH;
  const along = Math.min(ONE_PAGE.tipAlong, H / 4); // a low Page keeps a middle
  if (!onePage(stage, sheet) || f.x < 1 - ONE_PAGE.tipAcross || Math.min(f.y, H - f.y) > along) return false;
  return !up || up.g.y === (f.y > H / 2 ? H : 0);
}
