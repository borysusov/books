// What a Page Turn is made of: a Sheet in flight, the finger on it, and the Book they belong to.

import type { Params } from './config';
import type { Axis, Vec2 } from './math';
import type { Sample } from './samples';
import type { Spring } from './spring';
import type { Stage } from './stage';

export type Target = 'turned' | 'flat';

export type Turn = {
  sheet: number;
  /** 1: started flat and turning to the left; -1: started turned and coming back */
  dir: 1 | -1;
  /** grab point (sheet coords) and the fully turned position of its image */
  g: Vec2;
  gEnd: Vec2;
  /** P, the image of G, with velocity (the spring state) */
  s: Spring;
  target: Target | null;
  axis: Axis | null;
  lift: number;
  /** pointer mapping while held: corrected = image of G under the finger (with perspective) */
  corrected: boolean;
  anchorP: Vec2;
  anchorF: Vec2;
  /** a held Board (`isBoard`): the finger's px across and how far over the Board was when grabbed, and how far the finger is then from its grab point; `caught` in flight (`caughtOff`) */
  board: { cx: number; part: number; off: number; caught: boolean };
  /** radius cap set when the turn is re-anchored at the page edge (keeps that frame identical) */
  rCap: number;
  /** A corner that only lifts and lies down again (`lift`, `hover`): no Turn to anybody, until something takes the Sheet over. */
  peek: Peek | null;
};

/** A corner of the open Book: the right (1) or the left (-1) Page's, the upper or the lower one. */
export type Corner = { dir: 1 | -1; top: boolean };
/** How a corner lifts: how far in and up (page widths), and its spring's speed there and back. */
export type Lift = { dx: number; dy: number; up: number; down: number };
export type Peek = {
  how: Lift;
  corner: Corner;
  /** Seconds it is held up for, from its start; Infinity: until it is let down. */
  left: number;
  /** Held up and at rest: nothing moves. */
  rest: boolean;
};

/** A Turn in flight's target and velocity before a press caught it. */
export type Was = { target: Target | null; v: Vec2 };

/**
 * How a finger holds a Page where one Page is shown (#506): its height when it took the Page, how far right of it the Page
 * then was, the tilt the Page had, its tilt now, and for a Page held by its tip, where the tip was.
 */
export type Held = { y: number; off: number; lean: number; tilt: number | null; tipFrom: Vec2 | null };

export type Pointer = {
  id: number;
  state: 'pressed' | 'dragging' | 'vertical';
  downX: number;
  downY: number;
  downT: number;
  x: number;
  y: number;
  turn: Turn | null;
  samples: Sample[];
  fresh: boolean;
  /** pressed beside the Page (a drag from there still grabs it; a click does nothing) */
  outside: boolean;
  /** pressed where a click Turns forward (the right Page, or the right half of a single Page) */
  forward: boolean;
  /** a Sheet in flight caught by the press: as it was before, restored if the press is a click or a vertical drag */
  was: Was | null;
  /** the Page's outer edge was grabbed and eases to the finger once the drag starts (#69) */
  catchUp: boolean;
  /** pressed by a corner whose tip a drag takes (one Page shown) */
  tip: boolean;
  /** one Page shown: set once the finger has the Page (`take`) */
  held: Held | null;
  /** what is left of the catch-up: an offset from the held pose (for a tip, the share of its way), decaying on a spring, and its time left */
  lag: { s: Spring; left: number } | null;
  /** pressed on a Sheet that may not Turn yet (`mayTurn`): a click, or a drag that would Turn it, asks for it */
  waits: boolean;
};

/** The Book as it lies and its Sheets in flight: what the rules read and move. `TurnController` is the one there is. */
export type Book = { stage: Stage; params: Params; turned: boolean[]; turns: Turn[] };

/** Sheet `sheet` starts to Turn by its point `g`, from the side it lies on. */
export function newTurn(sheet: number, dir: 1 | -1, g: Vec2): Turn {
  const gEnd = { x: -g.x, y: g.y };
  const start = dir === 1 ? g : gEnd;
  return {
    sheet,
    dir,
    g,
    gEnd,
    s: { x: { ...start }, v: { x: 0, y: 0 } },
    target: null,
    axis: null,
    lift: 0,
    corrected: false,
    anchorP: { ...start },
    anchorF: { x: 0, y: 0 },
    board: { cx: 0, part: 0, off: 0, caught: false },
    rCap: Infinity,
    peek: null,
  };
}
