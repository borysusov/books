import { portServers, worktreePort } from './e2e-port.mjs';

// `pnpm e2e:stop` (#310): stops whatever listens on this worktree's `e2e` and `e2e:real` ports, and nothing else. A
// server of another checkout on the same port (a hash collision) is left alone (#323).
let stopped = 0;
for (const port of new Set([worktreePort(false), worktreePort(true)])) {
  for (const { pid, checkout, ours } of portServers(port)) {
    if (!ours) {
      console.log(`Left the server on port ${port} (pid ${pid}) alone: it belongs to ${checkout}.`);
      continue;
    }
    try {
      process.kill(pid, 'SIGTERM');
      console.log(`Stopped the e2e server on port ${port} (pid ${pid}).`);
    } catch (error) {
      if (error?.code !== 'ESRCH') throw error;
      console.log(`The e2e server on port ${port} (pid ${pid}) had already ended.`);
    }
    stopped++;
  }
}
if (!stopped) console.log('No e2e server is running for this worktree.');
