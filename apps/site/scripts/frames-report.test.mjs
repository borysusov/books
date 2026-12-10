import { describe, expect, it } from 'vitest';
import { report } from './frames-report.mjs';

// `pnpm frames:check` (#356): what the check prints and how it exits, as a pure function of the two measurements.
// `report(before, after, { base, head })` takes `main`'s measurement and the branch's, each in the shape `measure()`
// returns:
//   motions[motion][size][book] = runs   (motion: opening, cover, forward, back; book: 0-based Shelf position)
//   cubes[size][pair] = runs             (pair: `${at}→${to}`, 1-based)
//   settle[step] = { moved, changed }    (step: `${locale} ${at}→${to}`)
// with each run `{ longest, stalls }`, and returns `{ lines, code }`: the printed lines in order, and the exit code.
// A row that one side has no runs for is printed with "missing on branch" or "missing on main", every section still
// prints, and the code is then non-zero.

const run = (longest, stalls = 0) => ({ longest, stalls });
const runs = () => [run(17), run(18), run(17)];
const SIZES = ['desktop', 'phone'];
const MOTIONS = ['opening', 'cover', 'forward', 'back'];
const STEPS = ['en 1→2', 'en 2→1', 'be 1→2', 'be 2→1'];

/** A healthy two-Book measurement: every motion, size, Book, cube pair and settle step, nothing throttled. */
const measurement = () => ({
  motions: Object.fromEntries(MOTIONS.map((m) => [m, Object.fromEntries(SIZES.map((s) => [s, [runs(), runs()]]))])),
  cubes: Object.fromEntries(SIZES.map((s) => [s, { '1→2': runs(), '2→1': runs() }])),
  settle: Object.fromEntries(STEPS.map((step) => [step, { moved: 0, changed: 0 }])),
});

const NAMES = { base: 'aaa1111', head: 'bbb2222' };
const marked = (lines, mark) => lines.filter((l) => l.includes(mark));

describe('report, a row with no runs on the branch', () => {
  it('prints a motion row missing on the branch as "missing on branch", without crashing', () => {
    const after = measurement();
    after.motions.opening.phone.length = 1; // the branch measured only Book 1 at phone size
    const { lines } = report(measurement(), after, NAMES);
    const rows = marked(lines, 'missing on branch');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/phone/);
    expect(rows[0]).toMatch(/Book 2/);
  });

  it('prints a motion row as "missing on branch" when the branch has no runs at that size at all', () => {
    const after = measurement();
    delete after.motions.cover.desktop;
    const { lines } = report(measurement(), after, NAMES);
    const rows = marked(lines, 'missing on branch');
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).toMatch(/desktop/);
  });

  it('prints a Switch cube row missing on the branch as "missing on branch"', () => {
    const after = measurement();
    delete after.cubes.phone['2→1'];
    const { lines } = report(measurement(), after, NAMES);
    const rows = marked(lines, 'missing on branch');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/phone/);
    expect(rows[0]).toMatch(/2→1/);
  });

  it('prints a Switch settle row missing on the branch as "missing on branch", not NaN', () => {
    const after = measurement();
    delete after.settle['be 2→1'];
    const { lines } = report(measurement(), after, NAMES);
    const rows = marked(lines, 'missing on branch');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/be 2→1/);
    expect(lines.join('\n')).not.toMatch(/NaN/);
  });
});

describe('report, a row only on the branch', () => {
  it('prints a motion row only the branch has, marked "missing on main"', () => {
    const after = measurement();
    for (const m of MOTIONS) after.motions[m].phone.push(runs()); // the branch saw a third Book
    const { lines } = report(measurement(), after, NAMES);
    const rows = marked(lines, 'missing on main');
    expect(rows).toHaveLength(MOTIONS.length);
    for (const row of rows) {
      expect(row).toMatch(/phone/);
      expect(row).toMatch(/Book 3/);
    }
  });

  it('prints a Switch cube row only the branch has, marked "missing on main"', () => {
    const after = measurement();
    after.cubes.desktop['2→3'] = runs();
    const { lines } = report(measurement(), after, NAMES);
    const rows = marked(lines, 'missing on main');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/desktop/);
    expect(rows[0]).toMatch(/2→3/);
  });

  it('prints a Switch settle row only the branch has, marked "missing on main"', () => {
    const after = measurement();
    after.settle['pl 1→2'] = { moved: 0, changed: 0 };
    const { lines } = report(measurement(), after, NAMES);
    const rows = marked(lines, 'missing on main');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/pl 1→2/);
  });
});

describe('report, the exit code', () => {
  it('exits 0 and marks nothing missing when both sides have every row', () => {
    const { lines, code } = report(measurement(), measurement(), NAMES);
    expect(code).toBe(0);
    expect(marked(lines, 'missing on')).toHaveLength(0);
  });

  it('exits non-zero on a row missing on the branch, after every section is printed', () => {
    const after = measurement();
    after.motions.opening.desktop.length = 1; // in the first section
    const { lines, code } = report(measurement(), after, NAMES);
    expect(code).not.toBe(0);
    const text = lines.join('\n');
    for (const section of ['Opening', 'Cover Turn', 'Page Turns forward', 'Page Turns back', 'Switch cube'])
      expect(text).toContain(section);
    // the settle section, printed last, still has every row
    for (const step of STEPS) expect(text).toContain(step);
  });

  it('exits non-zero on a row missing on main', () => {
    const after = measurement();
    after.settle['pl 1→2'] = { moved: 0, changed: 0 };
    const { code } = report(measurement(), after, NAMES);
    expect(code).not.toBe(0);
  });

  it('exits non-zero on a Switch cube row missing on the branch', () => {
    const after = measurement();
    delete after.cubes.desktop['1→2'];
    const { code } = report(measurement(), after, NAMES);
    expect(code).not.toBe(0);
  });
});
