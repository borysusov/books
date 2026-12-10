import { describe, expect, it } from 'vitest';
import { regressed } from './regression.mjs';
import * as rules from './regression.mjs';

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

// #307: the Switch cube's rAF gaps are judged by the same rule. A cube run is `{ longest, stalls }` over 60 frames,
// like the Opening's; a 50 ms task during the cube makes its longest gap about 50 ms and drops frames.
describe('regressed, on the Switch cube’s runs', () => {
  it('marks a cube run with a 50 ms task in it as worse than main’s', () => {
    const main = [run(17, 0), run(18, 0), run(17, 0)];
    const branch = [run(50, 1), run(51, 1), run(50, 1)];
    expect(regressed(main, branch)).toBe(true);
  });

  it('does not mark a cube run that matches main’s', () => {
    const main = [run(17, 0), run(18, 0), run(17, 0)];
    const branch = [run(18, 0), run(17, 0), run(19, 0)];
    expect(regressed(main, branch)).toBe(false);
  });
});

// #307: a run where `main` itself drops most frames means the Mac was throttled or busy, and its numbers don't count.
// `throttled(main, frames)` takes `main`'s runs of one motion for one Book at one size, each `{ longest, stalls }`,
// and the frames one run recorded, and says whether `main`'s median run has more than half of them over 25 ms.
describe('throttled', () => {
  it('is throttled when main’s median run has most of its 60 frames over 25 ms', () => {
    // PR #302's run: 59 of 60 at 34 ms
    const main = [run(34, 59), run(35, 59), run(34, 58)];
    expect(rules.throttled(main, 60)).toBe(true);
  });

  it('is throttled when main’s median run has 31 of 60 frames over 25 ms', () => {
    const main = [run(34, 31), run(34, 31), run(34, 31)];
    expect(rules.throttled(main, 60)).toBe(true);
  });

  it('is not throttled when main’s median run has exactly half of its 60 frames over 25 ms', () => {
    const main = [run(34, 30), run(34, 30), run(34, 30)];
    expect(rules.throttled(main, 60)).toBe(false);
  });

  it('judges the median run, not one busy run', () => {
    const main = [run(34, 59), run(17, 0), run(18, 1)];
    expect(rules.throttled(main, 60)).toBe(false);
  });

  it('counts against the frames a run recorded: 31 of 120 (two Turns joined) is not most', () => {
    const main = [run(34, 31), run(34, 31), run(34, 31)];
    expect(rules.throttled(main, 120)).toBe(false);
  });

  it('is throttled when 61 of 120 frames are over 25 ms', () => {
    const main = [run(34, 61), run(34, 61), run(34, 61)];
    expect(rules.throttled(main, 120)).toBe(true);
  });
});
