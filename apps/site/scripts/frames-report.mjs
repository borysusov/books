// What `pnpm frames:check` prints and how it exits (#356), as a pure function of `main`'s measurement and the
// branch's, so it can be tested without a build or a browser. A row that only one side has runs for is printed as
// "missing on branch" or "missing on main" and makes the check exit non-zero once every section is printed: a
// comparison that leaves a row out would pass any change (ADR-0009).
import { regressed, throttled } from './regression.mjs';

export const RUNS = 3; // runs of each motion per Book and size: one stall can be chance, the same one three times is not
export const PAGE_TURNS = 2; // forward, then as many back: a short run of each, after the Cover Turn
export const FRAMES = 60; // rAF gaps one run of a motion records
export const STALL = 25; // ms: a rAF gap longer than this is a dropped frame the eye sees

const MOTIONS = {
  opening: 'Opening: a tap on a Shelf Cover',
  cover: 'Cover Turn: ArrowRight on a closed Book',
  forward: `Page Turns forward: ${PAGE_TURNS} ArrowRight after the Cover Turn, the longest gap of any and their frames added`,
  back: `Page Turns back: ${PAGE_TURNS} ArrowLeft after those, the longest gap of any and their frames added`,
};
const recorded = (motion) => (motion === 'forward' || motion === 'back' ? FRAMES * PAGE_TURNS : FRAMES);

/** The keys of either object, `main`'s first in its order, then those only the branch has. */
const keys = (a = {}, b = {}) => [...new Set([...Object.keys(a), ...Object.keys(b)])];
/** Runs that count: an absent or empty list is no runs. */
const some = (rs) => (rs?.length ? rs : undefined);
/** The mark of a row one side has nothing for, or '' when both have it. */
const missing = (main, branch) =>
  main === undefined ? '  missing on main' : branch === undefined ? '  missing on branch' : '';

/** Every compared run row, per section: a title, the frames one run recorded, and per row a label and both sides. */
function sections(before, after) {
  return [
    ...Object.entries(MOTIONS).map(([motion, title]) => {
      const b = before.motions?.[motion] ?? {};
      const a = after.motions?.[motion] ?? {};
      return {
        title: `${title}; rAF gaps over ${recorded(motion)} frames, ${RUNS} runs per Book`,
        frames: recorded(motion),
        rows: keys(b, a).flatMap((size) =>
          Array.from({ length: Math.max(b[size]?.length ?? 0, a[size]?.length ?? 0) }, (_, i) => ({
            label: `${size.padEnd(7)} Book ${i + 1}`,
            main: some(b[size]?.[i]),
            branch: some(a[size]?.[i]),
          })),
        ),
      };
    }),
    {
      title: `Switch cube: ArrowDown down the Shelf, then ArrowUp back; rAF gaps over ${FRAMES} frames, ${RUNS} runs per pair`,
      frames: FRAMES,
      rows: keys(before.cubes, after.cubes).flatMap((size) =>
        keys(before.cubes?.[size], after.cubes?.[size]).map((pair) => ({
          label: `${size.padEnd(7)} Books ${pair}`,
          main: some(before.cubes?.[size]?.[pair]),
          branch: some(after.cubes?.[size]?.[pair]),
        })),
      ),
    },
  ];
}

/**
 * `before` is `main`'s measurement and `after` the branch's, as `measure()` returns them; `base` and `head` name the
 * two commits. Returns the printed lines in order and the exit code: 1 when `main` ran on a throttled Mac (nothing
 * else printed) or when a row is missing on either side.
 */
export function report(before, after, { base, head }) {
  const lines = [];
  const all = sections(before, after);
  const runs = (rs, key) => (rs ?? []).map((r) => r[key]).join(' ');

  // ADR-0009: when `main` itself drops most frames, the Mac was throttled or busy, and no comparison counts
  const busy = all.flatMap(({ title, frames, rows }) =>
    rows.filter((r) => r.main && throttled(r.main, frames)).map((r) => ({ title, frames, ...r })),
  );
  if (busy.length) {
    lines.push(
      `\nThe Mac was throttled or busy: ${base}'s median run dropped most frames, so these numbers don't count.`,
    );
    for (const { title, frames, label, main } of busy)
      lines.push(`  ${title.split(':')[0]}  ${label}  frames > ${STALL} ms of ${frames}: ${runs(main, 'stalls')}`);
    lines.push('Run it again with nothing else building.');
    return { lines, code: 1 };
  }

  let gaps = 0; // rows one side has no runs for
  for (const { title, rows } of all) {
    lines.push(`\n${title} (${base} | ${head})`);
    for (const { label, main: rs, branch: as } of rows) {
      const mark = missing(rs, as) || (regressed(rs, as) ? '  ← worse' : '');
      if (mark.includes('missing')) gaps++;
      lines.push(
        `  ${label}  longest ms ${runs(rs, 'longest').padEnd(12)} | ${runs(as, 'longest').padEnd(12)}  frames > ${STALL} ms ${runs(rs, 'stalls').padEnd(6)} | ${runs(as, 'stalls')}${mark}`,
      );
    }
  }

  lines.push(
    `\nSwitch: the settled cube face against the curl that takes over, desktop (${base} | ${head}); pass = 0 px`,
  );
  const show = (v) => (v === undefined ? '' : String(v));
  for (const step of keys(before.settle, after.settle)) {
    const b = before.settle?.[step];
    const a = after.settle?.[step];
    const mark = missing(b, a) || (a.moved > b.moved ? '  ← worse' : '');
    if (mark.includes('missing')) gaps++;
    lines.push(
      `  ${step.padEnd(8)} Book moved px ${show(b?.moved).padEnd(4)} | ${show(a?.moved).padEnd(4)}  pixels changed ${show(b?.changed).padEnd(7)} | ${show(a?.changed)}${mark}`,
    );
  }

  if (gaps) lines.push(`\n${gaps} row(s) missing on one side: the two runs measured different Books, sizes or steps.`);
  return { lines, code: gaps ? 1 : 0 };
}
