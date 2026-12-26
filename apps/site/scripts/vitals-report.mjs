// What `pnpm vitals:check` (#493) makes of the paints and shifts a browser reported: the numbers, and whether they are
// good.
import { parseArgs } from 'node:util';
import { median } from './regression.mjs';

/** Google's limits for "good" (https://web.dev/articles/vitals, read 2026-12-26): LCP in ms, CLS without a unit. */
export const GOOD = { lcp: 2500, cls: 0.1 };

/** `[--runs n]`, 3 without it. Throws on anything else. */
export function options(argv) {
  const { values } = parseArgs({ args: argv, options: { runs: { type: 'string', default: '3' } } });
  if (!/^[1-9]\d*$/.test(values.runs)) throw new Error(`--runs takes a number of runs, not ${values.runs}`);
  return { runs: Number(values.runs) };
}

/**
 * Cumulative Layout Shift of `shifts` (`{ at, value }`, in order; https://web.dev/articles/cls): the largest sum of a
 * burst, in which each shift comes less than 1 s after the one before, and less than 5 s after the first.
 */
export function layoutShift(shifts) {
  let largest = 0;
  let burst = { sum: 0, first: -Infinity, last: -Infinity };
  for (const { at, value } of shifts) {
    if (at - burst.last >= 1000 || at - burst.first >= 5000) burst = { sum: 0, first: at, last: at };
    burst = { ...burst, sum: burst.sum + value, last: at };
    largest = Math.max(largest, burst.sum);
  }
  return largest;
}

/**
 * One load's numbers from what `record` (vitals-check.mjs) kept: `lcp`, `picture` and `cls`. `picture` is the first
 * sharp picture over a tenth of the window or more: a Cover, or the open Page. Throws where the load has no LCP or no
 * such picture, so a page that showed nothing never reads as good.
 */
export function numbers({ paints, pictures, shifts, window }) {
  const lcp = paints.at(-1);
  const picture = pictures.find(({ blurred, area }) => !blurred && area >= window / 10)?.at;
  if (lcp === undefined) throw new Error('the browser reported no Largest Contentful Paint');
  if (picture === undefined) throw new Error('no picture was drawn');
  return { lcp, picture, cls: layoutShift(shifts) };
}

const mark = (value, limit) => (value <= limit ? 'good' : 'NOT GOOD');
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;

/** The median of `key` over a screen's `loads`, its lowest and highest, and its mark. */
function cell(loads, key, limit, show) {
  const all = loads.map((load) => load[key]);
  const middle = median(loads, key);
  return `${show(middle)} (${show(Math.min(...all))} to ${show(Math.max(...all))}) ${mark(middle, limit)}`;
}

/** The table of `rows`, `[{ screen, size, loads }]`. */
export const report = (rows) =>
  [
    `| Screen | Size | Largest paint, LCP (good: up to ${GOOD.lcp / 1000} s) | First large picture sharp (same limit) | Layout shift, CLS (good: up to ${GOOD.cls}) |`,
    '| --- | --- | --- | --- | --- |',
    ...rows.map(({ screen, size, loads }) => {
      const cells = [
        cell(loads, 'lcp', GOOD.lcp, seconds),
        cell(loads, 'picture', GOOD.lcp, seconds),
        cell(loads, 'cls', GOOD.cls, (v) => v.toFixed(3)),
      ];
      return `| ${[screen, size, ...cells].join(' | ')} |`;
    }),
  ].join('\n');
