import { describe, expect, it } from 'vitest';
import { regressed } from './regression.mjs';

// `pnpm frames:check` (#288): the "← worse" rule from ADR-0009 as one function. It takes `main`'s runs and the branch's
// runs of one motion for one Book at one size, each run `{ longest, stalls }` (the longest rAF gap in ms, and the
// frames over 25 ms), and says whether the branch regressed: its median longest gap is more than 12 ms longer than
// `main`'s, or its median run has one more frame over 25 ms.

const run = (longest, stalls = 0) => ({ longest, stalls });

describe('regressed', () => {
  it('is not a regression when the median longest gap is exactly 12 ms longer than main’s', () => {
    // medians 20 and 32; a single slow run on either side doesn't count
    const main = [run(20), run(17), run(90)];
    const branch = [run(32), run(200), run(10)];
    expect(regressed(main, branch)).toBe(false);
  });

  it('is a regression when the median longest gap is more than 12 ms longer than main’s', () => {
    // medians 20 and 33
    const main = [run(20), run(17), run(90)];
    const branch = [run(33), run(40), run(10)];
    expect(regressed(main, branch)).toBe(true);
  });

  it('is not a regression when the median run has as many frames over 25 ms as main’s', () => {
    const main = [run(30, 2), run(30, 2), run(30, 2)];
    const branch = [run(30, 2), run(30, 2), run(30, 2)];
    expect(regressed(main, branch)).toBe(false);
  });

  it('is a regression when the median run has one more frame over 25 ms than main’s', () => {
    const main = [run(30, 2), run(30, 2), run(30, 2)];
    const branch = [run(30, 3), run(30, 3), run(30, 3)];
    expect(regressed(main, branch)).toBe(true);
  });
});
