import { describe, expect, it } from 'vitest';
import { e2ePort } from './e2e-port.mjs';

// The e2e port (#310): a linked worktree gets its own port from its checkout path; the main checkout keeps
// 3100 (`pnpm e2e`) and 3200 (`pnpm e2e:real`); E2E_PORT overrides everything.

const worktree = (checkoutPath, real = false, env = {}) => e2ePort({ checkoutPath, isMainCheckout: false, real, env });
const main = (real = false, env = {}) =>
  e2ePort({ checkoutPath: '/home/someone/dev/books', isMainCheckout: true, real, env });

const paths = Array.from({ length: 500 }, (_, i) => `/tmp/night-flow/example/wt/${i}`).concat([
  '/home/someone/dev/books/.claude/worktrees/a',
  '/home/someone/dev/books/.claude/worktrees/b',
]);

describe('e2ePort', () => {
  it('gives the same port for the same worktree path every time', () => {
    for (const path of ['/tmp/night-flow/example/wt/310', '/home/someone/dev/books/.claude/worktrees/a']) {
      for (const real of [false, true]) {
        const port = worktree(path, real);
        expect(Number.isInteger(port)).toBe(true);
        expect(worktree(path, real)).toBe(port);
      }
    }
  });

  it('gives the main checkout 3100, or 3200 when real is set', () => {
    expect(main(false)).toBe(3100);
    expect(main(true)).toBe(3200);
  });

  it('lets E2E_PORT win over everything', () => {
    const env = { E2E_PORT: '4321' };
    expect(main(false, env)).toBe(4321);
    expect(main(true, env)).toBe(4321);
    expect(worktree('/tmp/night-flow/example/wt/7', false, env)).toBe(4321);
    expect(worktree('/tmp/night-flow/example/wt/7', true, env)).toBe(4321);
  });

  it('keeps the e2e and e2e:real ranges apart, and neither includes 3456', () => {
    const e2e = new Set([main(false), ...paths.map((p) => worktree(p, false))]);
    const real = new Set([main(true), ...paths.map((p) => worktree(p, true))]);
    for (const port of [...e2e, ...real]) {
      expect(Number.isInteger(port)).toBe(true);
      expect(port).toBeGreaterThan(1024);
      expect(port).toBeLessThan(65536);
    }
    expect([...e2e].filter((port) => real.has(port))).toEqual([]);
    expect(e2e.has(3456)).toBe(false);
    expect(real.has(3456)).toBe(false);
  });
});
