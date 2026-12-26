// `pnpm film:check [commit]` (#491, ADR-0009): films every Book opening and closing in Safari in the iOS Simulator, on the
// real Books (BOOKS_STORE), and says whether anything flashed or the site's pink shows beside an open Book. It films the
// release build of this checkout, or of `commit`. `--runs <n>` films every Book n times (1 by default); `--keep-films`
// keeps the films too, not only the frames that stand out.
// It prints Books by Shelf position, never a slug or a Title, and saves only outside the repo: in `films` in BOOKS_STORE.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { filmFolder, line, options } from './film-options.mjs';
import { COLUMNS, judge, LostFrames } from './film-flashes.mjs';
import { filmBook, withSimulator } from './film-safari.mjs';
import { buildEnv, buildQuietly, framesBuild } from './frames-build.mjs';

const SITE = resolve(import.meta.dirname, '..');
const PORT = Number(process.env.FILM_PORT ?? 3458); // beside frames:check's 3456 and 3457
const TRIES = 3; // a film that lost too many frames is made again
const BUILD = framesBuild(false);
const git = (...args) => execFileSync('git', args, { cwd: SITE, encoding: 'utf8', stdio: 'pipe' }).trim();
const { commit, runs, keep } = options(process.argv.slice(2));

/** Builds `commit` in a worktree of its own under `tmp`: the folder of its site. */
function buildCommit(tmp, env) {
  const tree = join(tmp, 'tree');
  git('worktree', 'add', '--detach', tree, commit);
  const site = join(tree, 'apps/site');
  BUILD.assertBuildable(site, commit);
  execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], {
    cwd: tree,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  buildQuietly(BUILD, site, env);
  return site;
}

async function main() {
  const env = buildEnv();
  const name = commit
    ? git('rev-parse', '--short', commit)
    : git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain') ? '+changes' : '');
  const repo = resolve(SITE, git('rev-parse', '--git-common-dir'), '..');
  const folder = filmFolder(resolve(SITE, env.BOOKS_STORE), [repo, git('rev-parse', '--show-toplevel')], name);
  const tmp = mkdtempSync(join(tmpdir(), 'film-check-'));
  // however the check ends: the folder holds films of the real Books
  process.once('exit', () => {
    if (existsSync(join(tmp, 'tree'))) git('worktree', 'remove', '--force', join(tmp, 'tree'));
    rmSync(tmp, { recursive: true, force: true });
  });
  process.once('SIGINT', () => process.exit(130));
  const reader = join(tmp, 'film-frames');
  const read = (...args) => execFileSync(reader, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  let found = 0;

  /** Films a Book and judges the film: again while the film can't tell. */
  async function filmAndJudge(udid, root, run, book) {
    for (let tries = 1; ; tries++) {
      const label = `run-${run}-book-${book + 1}`;
      const film = join(keep ? folder : tmp, `${label}.mov`);
      const { books, ...at } = await filmBook({ udid, port: PORT, root, book, file: film });
      const frames = read('grid', film, String(COLUMNS))
        .trim()
        .split('\n')
        .map((frame) => JSON.parse(frame))
        .map(({ t, cells }) => ({ t, cells: Buffer.from(cells, 'base64') }));
      try {
        const flashes = judge(frames, at);
        for (const flash of flashes) console.log(`  run ${run}  Book ${book + 1}  ${line(flash)}`);
        if (!flashes.length) console.log(`  run ${run}  Book ${book + 1}  nothing stands out`);
        else {
          // each with the frame before it, which it is to be compared with
          const show = new Set(flashes.flatMap(({ frame }) => [frame - 1, frame]).filter((n) => n >= 0));
          const into = join(folder, label);
          mkdirSync(into, { recursive: true });
          read('save', film, into, ...[...show].map(String));
        }
        found += flashes.length;
        return books;
      } catch (e) {
        if (!(e instanceof LostFrames) || tries === TRIES) throw e;
        console.log(`  run ${run}  Book ${book + 1}  filmed again: ${e.message}`);
      }
    }
  }

  if (keep) mkdirSync(folder, { recursive: true });
  execFileSync('xcrun', ['swiftc', '-O', join(SITE, 'scripts/film-frames.swift'), '-o', reader]);
  console.log(`Building ${name}, ${BUILD.name}…`);
  if (!commit) buildQuietly(BUILD, SITE, env);
  const site = commit ? buildCommit(tmp, env) : SITE;
  console.log('Filming Safari in the iOS Simulator…');
  await withSimulator(async (udid) => {
    for (let run = 1; run <= runs; run++)
      for (let book = 0, books = 1; book < books; book++)
        books = await filmAndJudge(udid, join(site, 'out'), run, book);
  });
  console.log(
    found
      ? `${found} found. Look at the frames in ${folder.replace(homedir(), '~')}`
      : 'Nothing flashed, and no pink beside a Book.',
  );
  process.exitCode = found ? 1 : 0;
}

await main().catch((e) => {
  console.error(String(e.message ?? e));
  process.exitCode = 1;
});
