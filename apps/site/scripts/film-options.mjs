// What `pnpm film:check` (#491) is asked for, where it saves, and how it names what it found.
import { relative, isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';

/** `[commit] [--runs n] [--keep-films]`; without a commit, this checkout. Throws on anything else. */
export function options(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { runs: { type: 'string', default: '1' }, 'keep-films': { type: 'boolean', default: false } },
  });
  if (positionals.length > 1) throw new Error(`one commit to film, not ${positionals.join(' ')}`);
  if (!/^[1-9]\d*$/.test(values.runs)) throw new Error(`--runs takes a number of runs, not ${values.runs}`);
  return { commit: positionals[0], runs: Number(values.runs), keep: values['keep-films'] };
}

const within = (folder, path) => {
  const way = relative(folder, path);
  return !way.startsWith('..') && !isAbsolute(way);
};

/** Where a check of `name` saves: a new folder in the store. Throws when the store is inside one of `repos`, which is public. */
export function filmFolder(store, repos, name, now = new Date()) {
  if (repos.some((repo) => within(repo, store)))
    throw new Error('BOOKS_STORE is inside the repo: films of the real Books are kept outside it');
  const time = now.toISOString().slice(0, 19).replaceAll(':', '-');
  return join(store, 'films', `${time}-${name}`);
}

const KINDS = {
  blink: 'an area jumps and jumps back',
  shade: 'an area turns darker or lighter than before and after',
  pop: 'something shows only once the motion is over',
  'pink top': "the site's pink above the Page",
  'pink bottom': "the site's pink below the Page",
};

/** One line for something `judge` found. */
export const line = ({ motion, kind, frame, part }) =>
  `${motion}: ${KINDS[kind]}${part === undefined ? '' : `, ${(part * 100).toFixed(1)}% of the screen`} (frame ${frame})`;
