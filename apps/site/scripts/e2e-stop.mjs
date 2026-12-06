import { execFileSync } from 'node:child_process';
import { worktreePort } from './e2e-port.mjs';

// `pnpm e2e:stop` (#310): stops whatever listens on this worktree's `e2e` and `e2e:real` ports, and nothing else.
let stopped = 0;
for (const port of new Set([worktreePort(false), worktreePort(true)])) {
  let pids = [];
  try {
    const out = execFileSync('lsof', ['-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
    pids = [...new Set(out.split('\n').filter(Boolean).map(Number))];
  } catch {
    // lsof exits 1 when nothing listens
  }
  for (const pid of pids) {
    process.kill(pid, 'SIGTERM');
    console.log(`Stopped the e2e server on port ${port} (pid ${pid}).`);
    stopped++;
  }
}
if (!stopped) console.log('No e2e server is running for this worktree.');
