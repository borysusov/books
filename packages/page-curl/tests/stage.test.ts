import { describe, expect, it } from 'vitest';
import { DEFAULTS, ONE_PAGE } from '../src/core/config';
import {
  extent,
  foldRadius,
  followsEdge,
  forwardFrom,
  isBack,
  isBoard,
  isSpread,
  landingSpeed,
  leftEdge,
  onePage,
  rolls,
  spineOf,
} from '../src/core/stage';
import { stageOf } from './turns';

const boards = { board: 0.03, coverW: 1.05, back: true, backW: 1.08 };
const single = stageOf({ layout: 'single', ...boards });
const spread = stageOf({ layout: 'spread', ...boards });

describe('the Boards', () => {
  it('the back Board is the last Sheet, of a Book that has one', () => {
    expect([0, 2, 3, 4].map((j) => isBack(single, j))).toEqual([false, false, true, false]);
    expect(isBack(stageOf({}), 3)).toBe(false);
  });

  it('the Cover is stiff once its width is known, the back Board always, a Page never', () => {
    expect([0, 1, 2, 3].map((j) => isBoard(single, j))).toEqual([true, false, false, true]);
    expect([0, 3].map((j) => isBoard(stageOf({ board: 0.03 }), j))).toEqual([false, false]);
  });

  it('each Board has its own width, or the Page’s with the Board’s edge; a Page is 1 wide', () => {
    expect(extent(single, 0)).toEqual({ w: 1.05, board: 0.03 });
    expect(extent(single, 3)).toEqual({ w: 1.08, board: 0.03 });
    expect(extent(single, 1)).toEqual({ w: 1, board: 0 });
    expect(extent(stageOf({ board: 0.03, back: true }), 3)).toEqual({ w: 1.03, board: 0.03 });
    expect(extent(stageOf({}), 0)).toEqual({ w: 1, board: 0 });
  });

  it('the spine is as long as the Page', () => {
    expect(spineOf(single)).toEqual({ a: { x: 0, y: 0 }, b: { x: 0, y: 1.5 } });
  });
});

describe('where one Page and a Spread differ', () => {
  it('only a paper Page where one Page is shown is held the phone’s way', () => {
    expect([isSpread(single), isSpread(spread)]).toEqual([false, true]);
    expect([0, 1, 3].map((j) => onePage(single, j))).toEqual([false, true, false]);
    expect(onePage(spread, 1)).toBe(false);
  });

  it('it is held by its roll only coming back; a Board has none', () => {
    expect(rolls(single, { sheet: 1, dir: -1 })).toBe(true);
    expect(rolls(single, { sheet: 1, dir: 1 })).toBe(false);
    expect(rolls(single, { sheet: 0, dir: -1 })).toBe(false);
    expect(rolls(spread, { sheet: 1, dir: -1 })).toBe(false);
  });

  it('a Board’s edge follows the finger on a Spread; of one Page only the Cover’s as it opens', () => {
    for (const sheet of [0, 3])
      for (const dir of [1, -1] as const) expect(followsEdge(spread, { sheet, dir })).toBe(true);
    expect(followsEdge(single, { sheet: 0, dir: 1 })).toBe(true);
    expect(followsEdge(single, { sheet: 0, dir: -1 })).toBe(false);
    expect(followsEdge(single, { sheet: 3, dir: 1 })).toBe(false);
  });

  it('the Book’s left edge, and from where a press is for the next Sheet', () => {
    expect([leftEdge(single), leftEdge(spread)]).toEqual([0, -1]);
    expect([forwardFrom(single, false), forwardFrom(single, true)]).toEqual([0.5, -0.5]);
    expect([forwardFrom(spread, false), forwardFrom(spread, true)]).toEqual([0, 0]);
  });

  it('one Page rolls larger and lands faster, unless reduced motion is faster still; its Boards land as a Spread’s', () => {
    const { k, rMin, rMax, rSoft, omega } = DEFAULTS;
    expect(foldRadius(spread, DEFAULTS)).toEqual({ k, rMin, rMax, rSoft });
    expect(foldRadius(single, DEFAULTS)).toEqual({ k: ONE_PAGE.k, rMin, rMax: ONE_PAGE.rMax, rSoft });
    expect(landingSpeed(single, DEFAULTS, 1)).toBe(ONE_PAGE.omega);
    expect(landingSpeed(single, { ...DEFAULTS, omega: 60 }, 1)).toBe(60);
    expect(landingSpeed(single, DEFAULTS, 0)).toBe(omega);
    expect(landingSpeed(spread, DEFAULTS, 1)).toBe(omega);
  });
});
