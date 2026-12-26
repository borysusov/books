// `pnpm e2e:before-release` (#488, ADR-0009): every browser test that doesn't run on each change, before a Release: the
// public site's on the release build, then Edit mode's and sign-in's on the server build. One server at a time. The
// `dot` reporter names no passing test: a dot for each, then the failures and the totals.
import { spawnSync } from 'node:child_process';

const site = new URL('..', import.meta.url);
const run = (env, ...args) =>
  spawnSync('pnpm', ['exec', 'playwright', 'test', '--reporter=dot', ...args], {
    cwd: site,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  }).status === 0;

// both always run, so one failure doesn't hide another
const passed = [
  run({ E2E_RELEASE: '1' }, '--grep-invert', '@keep|@screenshots'),
  run({ E2E_RELEASE: '', E2E_EDIT: '1' }, '--grep-invert', '@screenshots'),
];
if (passed.includes(false)) process.exitCode = 1;
