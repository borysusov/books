import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { keepFailure } from './keep-failure.mjs';

// `pnpm frames` (#314): a failed run's trace and error context are copied out of Playwright's output folder, which the
// next run empties, into a kept folder that the run's output names.

const dirs = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'keep-failure-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A failed test's attachments, as Playwright reports them: a trace and an error context in its output folder. */
function failedRun() {
  const output = join(temp(), 'test-results', 'frames-frame-strips-site');
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'trace.zip'), 'trace');
  writeFileSync(join(output, 'error-context.md'), 'context');
  return {
    output,
    attachments: [
      { name: 'trace', contentType: 'application/zip', path: join(output, 'trace.zip') },
      { name: 'error-context', contentType: 'text/markdown', path: join(output, 'error-context.md') },
      { name: 'inline', contentType: 'text/plain', body: Buffer.from('no file') },
    ],
  };
}

describe('keepFailure', () => {
  it('copies a failed test’s trace and error context into a kept folder and returns that folder', () => {
    const { attachments } = failedRun();
    const root = temp();
    const kept = keepFailure({ status: 'failed', attachments }, root, new Date('2026-12-06T01:02:03Z'));
    expect(kept).toBe(join(root, '2026-12-06T01-02-03'));
    expect(readFileSync(join(kept, 'trace.zip'), 'utf8')).toBe('trace');
    expect(readFileSync(join(kept, 'error-context.md'), 'utf8')).toBe('context');
  });

  it('keeps the copy when the output folder is emptied by the next run', () => {
    const { output, attachments } = failedRun();
    const kept = keepFailure({ status: 'timedOut', attachments }, temp(), new Date('2026-12-06T01:02:03Z'));
    rmSync(output, { recursive: true });
    expect(existsSync(join(kept, 'trace.zip'))).toBe(true);
  });

  it('keeps nothing for a passing test', () => {
    const { attachments } = failedRun();
    const root = temp();
    expect(keepFailure({ status: 'passed', attachments }, root, new Date())).toBeUndefined();
    expect(existsSync(join(root, '2026-12-06T01-02-03'))).toBe(false);
  });
});
