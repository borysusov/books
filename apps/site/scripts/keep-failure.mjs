import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

/**
 * `pnpm frames` (#314): Playwright empties its output folder (`test-results/`) at the start of every run, so a passing
 * re-run deletes a failed run's trace. This copies a failed test's files (trace, error context, failure screenshot)
 * into `<root>/<time>/` and returns that folder; for a passing test it keeps nothing.
 */
export function keepFailure(result, root, now = new Date()) {
  if (result.status === 'passed' || result.status === 'skipped') return undefined;
  const files = result.attachments.filter((a) => a.path && existsSync(a.path));
  if (!files.length) return undefined;
  const kept = join(root, now.toISOString().slice(0, 19).replaceAll(':', '-'));
  mkdirSync(kept, { recursive: true });
  for (const { path } of files) copyFileSync(path, join(kept, basename(path)));
  return kept;
}

/** The Playwright reporter: keeps each failed test's files in `screenshots/frames-failed/` and names the folder. */
export default class KeepFailure {
  kept = [];
  onTestEnd(test, result) {
    const kept = keepFailure(result, join(process.cwd(), 'screenshots', 'frames-failed'));
    if (kept) this.kept.push(relative(process.cwd(), kept));
  }
  onEnd() {
    for (const kept of this.kept) console.log(`\nThe failed run's trace and error context are kept in ${kept}/`);
  }
}
