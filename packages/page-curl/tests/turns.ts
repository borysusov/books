// A Book with Sheets in flight, for the tests of the Page Turn's rules.
import { DEFAULTS } from '../src/core/config';
import type { Stage } from '../src/core/stage';
import { newTurn, type Book, type Turn } from '../src/core/turn';

/** Four Sheets, the Page 100 CSS px wide and 1.5 as high, seen from straight above; the spine at client x = 0, y = 0. */
export const stageOf = (over: Partial<Stage>): Stage => ({
  layout: 'spread',
  pageH: 1.5,
  nSheets: 4,
  project: (cx, cy) => ({ x: cx / 100, y: cy / 100 }),
  ...over,
});

/** That Book with `turned` Sheets turned and `turns` in flight. */
export const bookOf = (over: Partial<Stage>, turned = 0, turns: Turn[] = [], params = {}): Book => {
  const stage = stageOf(over);
  return {
    stage,
    params: { ...DEFAULTS, ...params },
    turned: Array.from({ length: stage.nSheets }, (_, j) => j < turned),
    turns,
  };
};

/** Sheet `sheet` in flight, taken by the middle of its outer edge. */
export const turnOf = (sheet: number, dir: 1 | -1, over: Partial<Turn> = {}): Turn => ({
  ...newTurn(sheet, dir, { x: 1, y: 0.75 }),
  ...over,
});

/** The grab point's image at (x, y), at rest. */
export const at = (x: number, y = 0.75) => ({ x: { x, y }, v: { x: 0, y: 0 } });
