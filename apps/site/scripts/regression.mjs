// The "← worse" rule from ADR-0009 for `pnpm frames:check` (#288): one motion, one Book, one size, `main`'s runs
// against the branch's, each run `{ longest, stalls }` (the longest rAF gap in ms, and the frames over 25 ms).

/** The frames over this many ms in one run are frames the eye sees dropped. */
export const STALL = 25;

/**
 * One run's rAF gaps as `{ longest, stalls }`, both in whole ms as the table prints them (#339): a frame one vsync late
 * on a 120 Hz screen is 25.0 ms give or take 0.1, and counted at a finer grain it flipped between runs of one build.
 */
export const summary = (gaps) => {
  const ms = gaps.map(Math.round);
  return { longest: Math.max(...ms), stalls: ms.filter((g) => g > STALL).length };
};

/** The middle value of `key` over the runs: one run of three can catch a stray slow frame on either build. */
export const median = (runs, key) => runs.map((r) => r[key]).sort((a, b) => a - b)[runs.length >> 1];

/** The highest value of `key` over the runs: the worst run. */
export const worst = (runs, key) => Math.max(...runs.map((r) => r[key]));

/**
 * Whether the branch regressed: its median longest gap is more than 12 ms longer than `main`'s, or its median run has
 * more frames over 25 ms than `main`'s worst run. 12 ms is above the 8 ms two builds of the same code differ by, and
 * below the 16 ms a 50 ms task in the motion adds (#273). Phones stutter at random, `main` too (a 33 ms frame in about
 * half the Opening runs), so a stutter `main` itself shows in one run doesn't count (#373).
 */
export const regressed = (main, branch) =>
  median(branch, 'longest') > median(main, 'longest') + 12 || median(branch, 'stalls') > worst(main, 'stalls');

/**
 * Whether `main`'s runs show a throttled or busy Mac: its median run (by frames over 25 ms) has more than half of the
 * `frames` one run recorded over 25 ms (#307; PR #302's run had 59 of 60 at 34 ms). Such numbers don't count: a
 * comparison against them would pass any change.
 */
export const throttled = (main, frames) => median(main, 'stalls') > frames / 2;
