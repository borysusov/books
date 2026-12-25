// The command line of `pnpm frames:check [base] [--server] [--first-visits <n> [--size desktop|phone] [--tap 0.5|3]]`
// (#421): without `--first-visits` it measures every motion, with it only the Opening on a first visit, n runs per build.
// Both are measured on the release build, or with `--server` on the server build (#467).
import { parseArgs } from 'node:util';

export const SIZES = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};
/** Where the Switch is measured: a phone, `SIZES.phone` with its touch screen, has none (#471). */
export const SWITCH_SIZES = ['desktop'];
export const TAPS = [500, 3000]; // ms from the Shelf's first byte to the tap: a quick one, and one after a look

/** The one of `all` that `--name` asks for, or all of them. */
function pick(name, value, all) {
  if (value === undefined) return all;
  if (!all.includes(value)) throw new Error(`--${name} takes one of ${all.join(', ')}, not ${value}`);
  return [value];
}

/**
 * `{ base, firstVisits, server }` from the arguments; `firstVisits` is undefined for the usual check. Throws on a wrong
 * one.
 */
export function options(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      'first-visits': { type: 'string' },
      size: { type: 'string' },
      tap: { type: 'string' },
      server: { type: 'boolean', default: false },
    },
  });
  if (positionals.length > 1) throw new Error(`one base to compare with, not ${positionals.join(' ')}`);
  const base = positionals[0] ?? 'origin/main';
  const { server } = values;
  const count = values['first-visits'];
  if (count === undefined) {
    if (values.size ?? values.tap) throw new Error('--size and --tap go with --first-visits <n>');
    return { base, firstVisits: undefined, server };
  }
  if (!/^[1-9]\d*$/.test(count)) throw new Error(`--first-visits takes a number of runs, not ${count}`);
  const seconds = TAPS.map((ms) => String(ms / 1000));
  return {
    base,
    firstVisits: {
      runs: Number(count),
      sizes: pick('size', values.size, Object.keys(SIZES)),
      taps: pick('tap', values.tap, seconds).map((s) => Number(s) * 1000),
    },
    server,
  };
}

/** `runs` runs of each build, taking turns, the other one first each time: a Mac that slows down slows both alike. */
export function* turns(runs) {
  for (let run = 1; run <= runs; run++)
    for (const side of run % 2 ? ['before', 'after'] : ['after', 'before']) yield { run, side };
}

/**
 * An error's first line and where it was thrown, without the real Books: the lines between are the browser's log, which
 * quotes the elements it found, Titles included; and a selector or an address carries a Book's slug.
 */
export const nameless = (stack) =>
  stack
    .split('\n')
    .filter((line, i) => i === 0 || /^\s+at /.test(line))
    .join('\n')
    .replace(/((?:["'`]|\/[a-z]{2})\/books\/)[^\s"'`\\\])?#]+/g, '$1…');

/** A build's errors without the real Books: each of their `slugs` masked, wherever it stands. */
export const withoutSlugs = (text, slugs) =>
  [...slugs].sort((a, b) => b.length - a.length).reduce((t, slug) => t.replaceAll(slug, '…'), text);
