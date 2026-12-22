// The table `pnpm frames:check` prints (#356): `main`'s runs (`before`) paired with the branch's (`after`) in every
// section, the motions, the Switch cube and the Switch settle, with ADR-0009's marks. A row that one side has no runs
// for is printed as "missing on branch" or "missing on main", and the check then fails once every section is printed:
// a comparison that leaves out a row can pass any change.
import { median, regressed, STALL, throttled } from './regression.mjs';

export const RUNS = 3; // runs of each motion per Book and size: one stall can be chance, the same one three times is not
export const PAGE_TURNS = 1; // forward, then as many back: a short run of each, after the Cover Turn
export const FRAMES = 60; // rAF gaps one run of a motion records
// the Opening on a first visit (#384): its rAF gaps from its View Transition's start, and this many frames after it ends
export const COLD_FRAMES = 60; // after the Opening's View Transition finishes: the Cover Turn
/** The throttled connection of a first visit's runs: a phone on 4G. */
export const COLD_NET = { rtt: 150, down: 9, up: 1.5 };
const COLD_LINE = `${COLD_NET.down} Mbit/s, ${COLD_NET.rtt} ms line`;
/** A first visit's run whose tap reloaded the page instead of playing the Opening: every frame counted dropped. */
export const reloaded = () => ({ longest: 9999, stalls: COLD_FRAMES, rise: 0, reload: true });

const MOTIONS = (pageTurns) => ({
  opening: 'Opening: a tap on a Shelf Cover',
  cover: 'Cover Turn: ArrowRight on a closed Book',
  forward: `Page Turns forward: ${pageTurns} ArrowRight after the Cover Turn, the longest gap of any and their frames added`,
  back: `Page Turns back: ${pageTurns} ArrowLeft after those, the longest gap of any and their frames added`,
});
/** The rAF gaps a motion's rows cover: one recording, or `pageTurns` joined for the Page Turns rows. */
const recorded = (motion, pageTurns) => (motion === 'forward' || motion === 'back' ? FRAMES * pageTurns : FRAMES);

/** The heading of a motion's table, with the frames its rows really cover (#340). */
export const heading = (motion, pageTurns) =>
  `${MOTIONS(pageTurns)[motion]}; rAF gaps over ${recorded(motion, pageTurns)} frames, ${RUNS} runs per Book`;

/** The keys of `a` in their order, then those only `b` has: a row on either side gets printed. */
const keys = (a = {}, b = {}) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
/** Runs recorded for a row, or none: `undefined` and `[]` both mean the side never measured it. */
const got = (rs) => (rs?.length ? rs : undefined);

/** The rows of one motion: per size, one per Book on either side. */
const motionRows = (before = {}, after = {}) =>
  keys(before, after).flatMap((size) => {
    const [bs = [], as = []] = [before[size], after[size]];
    return Array.from({ length: Math.max(bs.length, as.length) }, (_, i) => ({
      label: `${size.padEnd(7)} Book ${i + 1}`,
      main: got(bs[i]),
      branch: got(as[i]),
    }));
  });

/** The Switch cube's rows: per size, one per neighbouring pair on either side. */
const cubeRows = (before = {}, after = {}) =>
  keys(before, after).flatMap((size) =>
    keys(before[size], after[size]).map((pair) => ({
      label: `${size.padEnd(7)} Books ${pair}`,
      main: got(before[size]?.[pair]),
      branch: got(after[size]?.[pair]),
    })),
  );

/** The first-visit Opening's rows: per size and tap time, main's and the branch's cold runs, and the branch's warm ones. */
const coldRows = (before = {}, after = {}) =>
  keys(before, after).map((row) => ({
    label: row,
    main: got(before[row]?.cold),
    branch: got(after[row]?.cold),
    // a second visit in the same browser: what a first one has to match (ADR-0009's rule, cold against warm)
    warm: got(after[row]?.warm),
    // the Mac's state shows in main's warm runs: a cold run can drop frames, or reload, on its own
    mainWarm: got(before[row]?.warm?.filter((r) => !r.reload)),
  }));

/**
 * Whether a first visit's Covers rise in fewer than half the frames of `than`'s (#384): the median run's, as a rise is
 * whole or lost, not a frame short.
 */
const lostRise = (rs, than) => median(rs, 'rise') < median(than, 'rise') / 2;

const missing = (main, branch) => (!main ? '  missing on main' : !branch ? '  missing on branch' : '');

/**
 * The lines `frames:check` prints and its exit code: 1 when `main` was throttled (nothing compared, ADR-0009) or when a
 * row is missing on either side (after every section), else 0. "← worse" marks a regression but doesn't fail the check.
 */
export function report(before, after, { base, head }) {
  const sections = [
    ...Object.keys(MOTIONS(PAGE_TURNS)).map((motion) => ({
      title: heading(motion, PAGE_TURNS),
      frames: recorded(motion, PAGE_TURNS),
      rows: motionRows(before.motions?.[motion], after.motions?.[motion]),
    })),
    {
      title: `Switch cube: ArrowDown down the Shelf, then ArrowUp back; rAF gaps over ${FRAMES} frames, ${RUNS} runs per pair`,
      frames: FRAMES,
      rows: cubeRows(before.cubes, after.cubes),
    },
    {
      title: `Opening on a first visit: a new browser (nothing cached, no compiled GPU programs) through a ${COLD_LINE}, the tap that long after the Shelf's first byte; rAF gaps from its View Transition to ${COLD_FRAMES} frames after, ${RUNS} runs, Book 1, against the branch's second visit (warm)`,
      frames: COLD_FRAMES,
      rows: coldRows(before.cold, after.cold),
    },
  ];

  // ADR-0009: when `main` itself drops most frames, the Mac was throttled or busy, and no comparison counts
  const busy = sections.flatMap(({ title, frames, rows }) =>
    rows
      .map((r) => ({ ...r, main: r.mainWarm ?? r.main }))
      .filter((r) => r.main && throttled(r.main, frames))
      .map((r) => ({ title, frames, ...r })),
  );
  // a run whose tap reloaded the page instead of playing the Opening (#384)
  const runs = (rs, key) => (rs ?? []).map((r) => (r.reload ? 'reload' : r[key])).join(' ');
  if (busy.length)
    return {
      exitCode: 1,
      lines: [
        `\nThe Mac was throttled or busy: ${base}'s median run dropped most frames, so these numbers don't count.`,
        ...busy.map(
          ({ title, frames, label, main }) =>
            `  ${title.split(':')[0]}  ${label}  frames > ${STALL} ms of ${frames}: ${runs(main, 'stalls')}`,
        ),
        'Run it again with nothing else building.',
      ],
    };

  const lines = [];
  let gaps = 0;
  for (const { title, rows } of sections) {
    lines.push(`\n${title} (${base} | ${head})`);
    for (const { label, main: rs, branch: as, warm } of rows) {
      const mark =
        missing(rs, as) ||
        (regressed(rs, as) || lostRise(as, rs) ? '  ← worse' : '') +
          (warm && (regressed(warm, as) || lostRise(as, warm)) ? '  ← worse than a second visit' : '');
      if (!rs || !as) gaps++;
      const rise = warm ? `  rise in frames ${runs(rs, 'rise').padEnd(8)} | ${runs(as, 'rise')}` : '';
      const second = warm
        ? `  warm ${runs(warm, 'longest')} ms, ${runs(warm, 'stalls')} frames, rise ${runs(warm, 'rise')}`
        : '';
      lines.push(
        `  ${label}  longest ms ${runs(rs, 'longest').padEnd(12)} | ${runs(as, 'longest').padEnd(12)}  frames > ${STALL} ms ${runs(rs, 'stalls').padEnd(6)} | ${runs(as, 'stalls')}${rise}${second}${mark}`,
      );
    }
  }
  lines.push(
    `\nSwitch: the settled cube face against the curl that takes over, desktop (${base} | ${head}); pass = 0 px`,
  );
  for (const step of keys(before.settle, after.settle)) {
    const [b, a] = [before.settle?.[step], after.settle?.[step]];
    const mark = missing(b, a) || (a.moved > b.moved ? '  ← worse' : '');
    if (!b || !a) gaps++;
    lines.push(
      `  ${step.padEnd(8)} Book moved px ${String(b?.moved ?? '').padEnd(4)} | ${String(a?.moved ?? '').padEnd(4)}  pixels changed ${String(b?.changed ?? '').padEnd(7)} | ${a?.changed ?? ''}${mark}`,
    );
  }
  if (gaps)
    lines.push(
      `\n${gaps} row${gaps === 1 ? '' : 's'} measured on one side only: ${base} and ${head} measured different Books, sizes or steps, so this comparison doesn't count. Run it again.`,
    );
  return { lines, exitCode: gaps ? 1 : 0 };
}
