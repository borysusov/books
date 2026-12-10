import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// A port collision between checkouts (#323): a server listening on this checkout's e2e port that belongs to another
// checkout is never used by `pnpm e2e` nor stopped by `pnpm e2e:stop`; this checkout's own server is still reused.
// Each test starts a tiny server on a free port, from a given working directory, and points E2E_PORT at it.

const SITE = resolve(import.meta.dirname, '..');
const servers = [];
const temps = [];

/** An environment for the e2e scripts: E2E_PORT set, and run as on the owner's Mac (not CI, not e2e:real). */
function env(port, extra = {}) {
  const e = { ...process.env, E2E_PORT: String(port), ...extra };
  delete e.CI;
  delete e.E2E_REAL;
  return e;
}

/** Starts a server on a free port with `cwd` as its working directory; resolves with its process and port. */
function startServer(cwd) {
  const child = spawn(
    process.execPath,
    [
      '-e',
      "const s = require('node:http').createServer((q, r) => r.end('ok')); s.listen(0, () => console.log(s.address().port));",
    ],
    { cwd, stdio: ['ignore', 'pipe', 'inherit'] },
  );
  servers.push(child);
  return new Promise((done, fail) => {
    child.once('error', fail);
    child.stdout.once('data', (data) => done({ child, port: Number(String(data).trim()) }));
  });
}

const alive = (child) => child.exitCode === null && child.signalCode === null;

/** A linked worktree of a throwaway repository: another checkout, not this one. Returns its real path. */
function otherCheckout() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'books-e2e-other-')));
  temps.push(root);
  const repo = join(root, 'repo');
  const worktree = join(root, 'wt');
  mkdirSync(repo);
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  git(repo, 'init', '-q');
  git(repo, '-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', 'commit', '-q', '--allow-empty', '-m', 'init');
  git(repo, 'worktree', 'add', '-q', worktree);
  mkdirSync(join(worktree, 'apps', 'site'), { recursive: true });
  return worktree;
}

afterEach(() => {
  for (const child of servers.splice(0)) if (alive(child)) child.kill('SIGKILL');
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('pnpm e2e on a port held by a server', () => {
  it('fails before testing when the server belongs to another checkout, naming that checkout and E2E_PORT', async () => {
    const other = otherCheckout();
    const { child, port } = await startServer(join(other, 'apps', 'site'));

    const run = spawnSync('pnpm', ['run', 'e2e', '--list'], { cwd: SITE, env: env(port), encoding: 'utf8' });
    const output = `${run.stdout}\n${run.stderr}`;

    expect(run.status).not.toBe(0);
    expect(output).toContain(other);
    expect(output).toContain('E2E_PORT');
    expect(alive(child)).toBe(true);
  }, 120_000);

  it('still reuses the server when it belongs to this checkout', async () => {
    const { child, port } = await startServer(SITE);

    const run = spawnSync('pnpm', ['run', 'e2e', '--list'], { cwd: SITE, env: env(port), encoding: 'utf8' });

    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(alive(child)).toBe(true);
  }, 120_000);
});

describe('pnpm e2e:stop', () => {
  it("leaves another checkout's server alone and exits 0", async () => {
    const other = otherCheckout();
    const { child, port } = await startServer(join(other, 'apps', 'site'));

    const run = spawnSync(process.execPath, ['scripts/e2e-stop.mjs'], { cwd: SITE, env: env(port), encoding: 'utf8' });

    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    // give a SIGTERM, had one been sent, time to land
    await new Promise((r) => setTimeout(r, 500));
    expect(alive(child)).toBe(true);
    expect(() => process.kill(child.pid, 0)).not.toThrow();
  }, 60_000);

  it("exits 0 when this checkout's server has already ended by the time it is stopped", async () => {
    const { child, port } = await startServer(SITE);
    const exited = new Promise((done) => child.once('exit', done));

    // the server ends right before e2e:stop's signal reaches it: the signal then fails with ESRCH, as for a process
    // that has already gone
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'books-e2e-gone-')));
    temps.push(dir);
    const preload = join(dir, 'gone.mjs');
    writeFileSync(
      preload,
      `const target = ${child.pid};
const kill = process.kill.bind(process);
process.kill = (pid, signal = 'SIGTERM') => {
  if (Number(pid) === target && signal !== 0) {
    try { kill(target, 'SIGKILL'); } catch {}
    throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH', errno: -3, syscall: 'kill' });
  }
  return kill(pid, signal);
};
`,
    );

    const run = spawnSync(process.execPath, ['--import', preload, 'scripts/e2e-stop.mjs'], {
      cwd: SITE,
      env: env(port),
      encoding: 'utf8',
    });

    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    await exited; // e2e:stop did go for this checkout's own server
  }, 60_000);
});
