// The Book a Turn plays on: which of its Sheets are stiff Boards, how large they are, and, for all the gesture's
// files, where one Page shown (a phone, a narrow window) and a Spread differ.

import { DEFAULTS, INSTANT, ONE_PAGE } from './config';
import type { Closed } from './frame';
import type { RadiusParams, Spine, Vec2 } from './math';

/** One Page shown, or two side by side. */
export type Layout = 'single' | 'spread';

export type Stage = {
  layout: Layout;
  /** Turns are instant, a closed Book changes its size and place at once, not as its Board Turns, and no corner lifts. */
  reducedMotion?: boolean;
  pageH: number;
  nSheets: number;
  /** the first Sheet that Turns: those before it lie turned for good (a phone shows no Cover); 0 without it */
  first?: number;
  /** the Cover's Board past the Page above and below (page widths): Sheet 0 is [0, coverW] × [−board, pageH + board] */
  board?: number;
  /** the Cover's width from the spine (page widths, `coverWidth`): with it, Sheet 0 Turns as a stiff board */
  coverW?: number;
  /** The last Sheet is the back Board: stiff as the Cover, the End card on its front and the Back cover on its back (#425). */
  back?: boolean;
  /** the Back cover's width from the spine (page widths, `coverWidth`); 1 + board without it */
  backW?: number;
  /** client px → point on the plane z = h (sheet coordinates), with the Book closed so far: as it is, unless given (#426) */
  project(cx: number, cy: number, h: number, closed?: Closed): Vec2;
};

/** Sheet j is the back Board. */
export const isBack = (stage: Stage, j: number): boolean => !!stage.back && j === stage.nSheets - 1;

/** Sheet j Turns as a stiff board: the Cover, or the back Board. */
export const isBoard = (stage: Stage, j: number): boolean =>
  (j === 0 && stage.coverW !== undefined) || isBack(stage, j);

/** Sheet j's width from the spine and how far it reaches past the Page above and below: the Cover is the front Board, the last Sheet may be the back one. */
export function extent(stage: Stage, j: number): { w: number; board: number } {
  const board = stage.board ?? 0;
  const own = j === 0 ? stage.coverW : stage.backW;
  return j === 0 || isBack(stage, j) ? { w: own ?? 1 + board, board } : { w: 1, board: 0 };
}

export const spineOf = (stage: Stage): Spine => ({ a: { x: 0, y: 0 }, b: { x: 0, y: stage.pageH } });

// Where one Page and a Spread differ. The gesture's other files ask here, and none reads `stage.layout`.

export const isSpread = (stage: Stage): boolean => stage.layout === 'spread';

/** A paper Page where one Page is shown: the finger holds it by `take` and `pose` (follow.ts), not as a Spread's (#506). */
export const onePage = (stage: Stage, sheet: number): boolean => !isSpread(stage) && !isBoard(stage, sheet);

/** Held by its roll's edge: a paper Page coming back where one Page is shown. A board has no roll. */
export const rolls = (stage: Stage, { sheet, dir }: { sheet: number; dir: 1 | -1 }): boolean =>
  onePage(stage, sheet) && dir === -1;

/**
 * A held Board keeps its grab point under the finger, while the Book changes size and place with it (#426). Not where
 * one Page is shown and the Board lies off the screen (the turned Cover) or its edge hardly moves at first (the back
 * one, as the Book grows): there a Page's width of the finger's way Turns it over.
 */
export const followsEdge = (stage: Stage, { sheet, dir }: { sheet: number; dir: 1 | -1 }): boolean =>
  isSpread(stage) || (sheet === 0 && dir === 1);

/** The open Book's left edge: one Page's is the spine, as its turned Pages lie off the screen. */
export const leftEdge = (stage: Stage): number => (isSpread(stage) ? -1 : 0);

/**
 * A press from here to the right is for the next Sheet, left of it for the last turned one: the spine, or the middle of
 * one Page. The closed Back cover (`shutBack`) lies as the Cover does, mirrored.
 */
export const forwardFrom = (stage: Stage, shutBack: boolean): number => (isSpread(stage) ? 0 : shutBack ? -0.5 : 0.5);

/** The radius a fold has: one Page's roll is larger and softer. */
export function foldRadius(stage: Stage): RadiusParams {
  const { k, rMin, rMax, rSoft } = DEFAULTS;
  return isSpread(stage) ? { k, rMin, rMax, rSoft } : { k: ONE_PAGE.k, rMin, rMax: ONE_PAGE.rMax, rSoft };
}

/** The speed (ω) of the spring that lands Sheet `sheet`. */
export function landingSpeed(stage: Stage, sheet: number): number {
  if (stage.reducedMotion) return INSTANT;
  return onePage(stage, sheet) ? ONE_PAGE.omega : DEFAULTS.omega;
}
