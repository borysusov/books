import { describe, expect, it } from 'vitest';
import { FRAMES, firstVisits, reloaded, report, RUNS } from './frames-report.mjs';

// `pnpm frames:check` (#356): `report(before, after, { base, head, build })` pairs main's runs (`before`) with the branch's
// (`after`) in every section (the motions, the Switch cube, the Switch settle) and returns the lines to print and the
// exit code. A row that one side has no runs for is printed with "missing on branch" or "missing on main", every
// section still prints, and the exit code is then non-zero.

const run = (longest = 20, stalls = 0) => ({ longest, stalls });
const runs = () => [run(), run(), run()];
const books = (n) => Array.from({ length: n }, runs);
const motions = (n) => ({
  opening: { desktop: books(n), phone: books(n) },
  turn: { desktop: books(n), phone: books(n) },
});
const pairs = () => ({ '1→2': runs(), '2→1': runs() });
const still = () => ({ moved: 0 });
const visits = (rise = 33) => runs().map((r) => ({ ...r, rise }));
const cold = () => ({ cold: visits(), warm: visits() });
const side = () => ({
  cold: { 'desktop tap 0.5 s': cold(), 'phone tap 3 s': cold() },
  motions: motions(2),
  cubes: { desktop: pairs(), phone: pairs() },
  settle: { 'en 1→2': still(), 'en 2→1': still() },
});
const LABELS = { base: 'main0001', head: 'branch01', build: 'the release build' };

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
    delete after.motions.turn.phone;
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
    before.motions.turn.desktop = before.motions.turn.desktop.slice(0, 1); // no desktop Book 2 on main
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

describe('firstVisits', () => {
  const visit = (longest, stalls, rise) => ({ longest, stalls, rise });
  const smooth = () => visit(17, 0, 72);
  const visits = (cold, warm = cold.map(smooth)) => ({ 'phone   tap 0.5 s': { cold, warm } });
  /** The lines of the first or second visits of one build. */
  const part = (lines, build, name) => {
    const at = lines.findIndex((l) => l.includes(build) && l.includes(name));
    return lines.slice(at, at + 5).join('\n');
  };

  it('prints every run and the counts of the bad ones, per build, for the first and the second visit (#421)', () => {
    const before = visits([smooth(), visit(100, 1, 72), visit(26, 2, 10), visit(25, 0, 11)]);
    const after = visits(
      [visit(99, 1, 72), reloaded(), visit(120, 3, 2), smooth()],
      [smooth(), smooth(), visit(33, 1, 72), smooth()],
    );
    const { lines, exitCode } = firstVisits(before, after, LABELS);
    expect(exitCode).toBe(0);

    const main = part(lines, 'main0001', 'first visit');
    expect(main).toMatch(/longest ms +17 100 26 25\n/);
    expect(main).toMatch(/frames > 25 ms +0 1 2 0\n/);
    expect(main).toMatch(/rise in frames +72 72 10 11\n/);
    expect(main).toContain('a frame of 100 ms or more: 1 of 4');
    expect(main).toContain('any frame > 25 ms: 2 of 4');
    expect(main).toContain('rise in 10 frames or fewer: 1 of 4');

    const branch = part(lines, 'branch01', 'first visit');
    expect(branch).toMatch(/longest ms +99 reload 120 17\n/);
    expect(branch).toContain('a frame of 100 ms or more: 2 of 4');
    expect(branch).toContain('any frame > 25 ms: 3 of 4');
    expect(branch).toContain('rise in 10 frames or fewer: 2 of 4');
    expect(branch).toContain('reloaded: 1 of 4');

    expect(part(lines, 'main0001', 'second visit')).toContain('any frame > 25 ms: 0 of 4');
    expect(part(lines, 'branch01', 'second visit')).toContain('any frame > 25 ms: 1 of 4');
  });

  it('marks a regression by the same rules as the usual three runs (#421)', () => {
    const good = visits([smooth(), smooth(), smooth()]);
    const slow = visits([visit(60, 1, 72), visit(60, 1, 72), smooth()]);
    expect(firstVisits(good, slow, LABELS).lines.join('\n')).toMatch(/← worse(?! than)/);
    expect(firstVisits(good, good, LABELS).lines.join('\n')).not.toContain('←');
  });

  it('counts nothing when main’s second visits show a throttled or busy Mac (#421)', () => {
    const busy = visits([smooth()], [visit(34, 59, 72)]);
    const { lines, exitCode } = firstVisits(busy, visits([smooth()]), LABELS);
    expect(exitCode).toBe(1);
    expect(lines.join('\n')).toContain('throttled or busy');
  });

  it('prints numbers only: nothing else a run may carry (#421)', () => {
    const named = visits([{ ...smooth(), path: '/books/a-real-slug', title: 'A real Title' }]);
    expect(firstVisits(named, named, LABELS).lines.join('\n')).not.toMatch(/a-real-slug|A real Title/);
  });
});

it('names the build it measured in its first line, also when nothing counts (#467)', () => {
  const busy = side();
  for (const row of Object.values(busy.cold)) row.warm = [run(34, 59), run(34, 59), run(34, 59)];
  const visits = { 'phone   tap 0.5 s': cold() };
  const slow = { 'phone   tap 0.5 s': { ...cold(), warm: [run(34, 59)] } };
  for (const { lines } of [
    report(side(), side(), LABELS),
    report(busy, side(), LABELS),
    firstVisits(visits, visits, LABELS),
    firstVisits(slow, visits, LABELS),
  ])
    expect(lines[0]).toBe('\nMeasured: the release build, main0001 against branch01');
});

it('keeps the usual check at 3 runs of 60 frames (ADR-0009)', () => {
  expect([RUNS, FRAMES]).toEqual([3, 60]);
});
