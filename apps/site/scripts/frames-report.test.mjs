import { describe, expect, it } from 'vitest';
import { heading, PAGE_TURNS, reloaded, report } from './frames-report.mjs';

// `pnpm frames:check` (#356): `report(before, after, { base, head })` pairs main's runs (`before`) with the branch's
// (`after`) in every section (the motions, the Switch cube, the Switch settle) and returns the lines to print and the
// exit code. A row that one side has no runs for is printed with "missing on branch" or "missing on main", every
// section still prints, and the exit code is then non-zero.

const run = (longest = 20, stalls = 0) => ({ longest, stalls });
const runs = () => [run(), run(), run()];
const books = (n) => Array.from({ length: n }, runs);
const motions = (n) => ({
  opening: { desktop: books(n), phone: books(n) },
  cover: { desktop: books(n), phone: books(n) },
  forward: { desktop: books(n), phone: books(n) },
  back: { desktop: books(n), phone: books(n) },
});
const pairs = () => ({ '1→2': runs(), '2→1': runs() });
const still = () => ({ moved: 0, changed: 0 });
const visits = (rise = 33) => runs().map((r) => ({ ...r, rise }));
const cold = () => ({ cold: visits(), warm: visits() });
const side = () => ({
  cold: { 'desktop tap 0.5 s': cold(), 'phone tap 3 s': cold() },
  motions: motions(2),
  cubes: { desktop: pairs(), phone: pairs() },
  settle: { 'en 1→2': still(), 'en 2→1': still() },
});
const LABELS = { base: 'main0001', head: 'branch01' };

const marked = (lines, mark) => lines.filter((l) => l.includes(mark));

describe('report', () => {
  it('exits 0 and marks nothing missing when both sides have the same rows', () => {
    const { lines, exitCode } = report(side(), side(), LABELS);
    expect(marked(lines, 'missing on')).toEqual([]);
    expect(exitCode).toBe(0);
  });

  it('prints a motion row with no runs on the branch as "missing on branch", without crashing', () => {
    const after = side();
    after.motions.opening.phone = after.motions.opening.phone.slice(0, 1); // no phone Book 2
    const { lines } = report(side(), after, LABELS);
    const missing = marked(lines, 'missing on branch');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatch(/phone\s+Book 2/);
  });

  it('prints every row of a size the branch has no runs for as "missing on branch", without crashing', () => {
    const after = side();
    delete after.motions.cover.phone;
    const { lines } = report(side(), after, LABELS);
    const missing = marked(lines, 'missing on branch');
    expect(missing).toHaveLength(2);
    expect(missing.some((l) => /phone\s+Book 1/.test(l))).toBe(true);
    expect(missing.some((l) => /phone\s+Book 2/.test(l))).toBe(true);
  });

  it('prints a Switch cube row with no runs on the branch as "missing on branch"', () => {
    const after = side();
    delete after.cubes.desktop['2→1'];
    const { lines } = report(side(), after, LABELS);
    const missing = marked(lines, 'missing on branch');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatch(/desktop\s+Books 2→1/);
  });

  it('prints a Switch settle row with no run on the branch as "missing on branch"', () => {
    const after = side();
    delete after.settle['en 2→1'];
    const { lines } = report(side(), after, LABELS);
    const missing = marked(lines, 'missing on branch');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toContain('en 2→1');
  });

  it('prints a motion row present only on the branch, marked "missing on main"', () => {
    const before = side();
    before.motions.forward.desktop = before.motions.forward.desktop.slice(0, 1); // no desktop Book 2 on main
    const { lines } = report(before, side(), LABELS);
    const missing = marked(lines, 'missing on main');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatch(/desktop\s+Book 2/);
  });

  it('prints a Switch cube row present only on the branch, marked "missing on main"', () => {
    const after = side();
    after.cubes.phone['2→3'] = runs();
    const { lines } = report(side(), after, LABELS);
    const missing = marked(lines, 'missing on main');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatch(/phone\s+Books 2→3/);
  });

  it('prints a Switch settle row present only on the branch, marked "missing on main"', () => {
    const after = side();
    after.settle['be 1→2'] = still();
    const { lines } = report(side(), after, LABELS);
    const missing = marked(lines, 'missing on main');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toContain('be 1→2');
  });

  it('exits non-zero on a missing row, after printing every section', () => {
    const after = side();
    after.motions.opening.desktop = after.motions.opening.desktop.slice(0, 1); // first section: Book 2 missing
    const { lines, exitCode } = report(side(), after, LABELS);
    expect(exitCode).not.toBe(0);
    // the sections after it still print their rows: the cube pairs and the last settle step
    expect(lines.some((l) => /phone\s+Books 2→1/.test(l))).toBe(true);
    expect(lines.some((l) => l.includes('en 2→1'))).toBe(true);
  });

  it('exits non-zero when the only missing row is present only on the branch', () => {
    const after = side();
    after.settle['be 1→2'] = still();
    expect(report(side(), after, LABELS).exitCode).not.toBe(0);
  });

  it('marks a first visit worse than a second one, and prints a tap that reloaded the page (#384)', () => {
    const after = side();
    after.cold['desktop tap 0.5 s'].cold = [reloaded(), run(300, 3), reloaded()];
    const { lines, exitCode } = report(side(), after, LABELS);
    const row = lines.find((l) => l.includes('desktop tap 0.5 s'));
    expect(row).toContain('reload 300 reload');
    expect(row).toContain('← worse than a second visit');
    expect(row).toContain('← worse');
    expect(lines.find((l) => l.includes('phone tap 3 s'))).not.toContain('←');
    expect(exitCode).toBe(0);
  });

  it('marks a first visit whose Covers do not rise, though its Opening is smooth (#384)', () => {
    const after = side();
    after.cold['desktop tap 0.5 s'].cold = visits(2);
    const { lines } = report(side(), after, LABELS);
    const row = lines.find((l) => l.includes('desktop tap 0.5 s'));
    expect(row).toContain('33 33 33 | 2 2 2');
    expect(row).toContain('← worse than a second visit');
    expect(lines.find((l) => l.includes('phone tap 3 s'))).not.toContain('←');
  });

  it('reads a busy Mac from main’s second visits, not from its first ones, which can reload (#384)', () => {
    const before = side();
    before.cold['desktop tap 0.5 s'].cold = [reloaded(), reloaded(), reloaded()];
    before.cold['desktop tap 0.5 s'].warm = [reloaded(), run(), run()];
    expect(report(before, side(), LABELS).lines.join('\n')).not.toContain('throttled or busy');
  });
});

// `heading(motion, pageTurns)` (#340): the heading text of a motion's table, with the frames its rows really cover:
// 60 per recording, and the Page Turns rows join `pageTurns` recordings.
describe('heading', () => {
  it('says 120 frames for the Page Turns forward and back while pageTurns is 2, and 60 for the Opening and Cover Turn', () => {
    expect(heading('forward', 2)).toContain('over 120 frames');
    expect(heading('back', 2)).toContain('over 120 frames');
    expect(heading('opening', 2)).toContain('over 60 frames');
    expect(heading('cover', 2)).toContain('over 60 frames');
  });

  it('follows pageTurns, so changing PAGE_TURNS keeps the heading right', () => {
    expect(heading('forward', 3)).toContain('over 180 frames');
    expect(heading('back', 1)).toContain('over 60 frames');
    expect(heading('opening', 3)).toContain('over 60 frames');
  });

  it('prints the same heading in the report as heading() gives for PAGE_TURNS', () => {
    const { lines } = report(side(), side(), LABELS);
    for (const motion of ['opening', 'cover', 'forward', 'back']) {
      expect(lines.some((l) => l.includes(heading(motion, PAGE_TURNS)))).toBe(true);
    }
  });
});
