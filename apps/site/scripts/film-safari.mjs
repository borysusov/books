// The film check's hands (#491): a Simulator of its own, the built site with a script in its pages that taps, and the
// recording of Safari. Nothing here says what is on a film: film-flashes.mjs does.
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { parseHeaders, responseFor } from './static-serve.mjs';

/** The check's own Simulator, made on the first run, so it never takes one another session uses. */
const NAME = 'Books film check';
const TYPE = 'iPhone 18 Pro';
const FILM = '/__film'; // the page script's own address
const SPEED = 0.25; // the site's motions on the film, against what a Visitor sees

const simctl = (...args) => execFileSync('xcrun', ['simctl', ...args], { encoding: 'utf8', stdio: 'pipe' });

/** Starts the Simulator, runs `film(udid)`, shuts it down. One that already runs is another film check's. */
export async function withSimulator(film) {
  const all = Object.values(JSON.parse(simctl('list', 'devices', 'available', '--json')).devices).flat();
  const own = all.find((d) => d.name === NAME);
  if (own && own.state !== 'Shutdown')
    throw new Error(`the Simulator "${NAME}" is ${own.state}: another film check runs, or left it so (shut it down)`);
  const udid = own?.udid ?? simctl('create', NAME, TYPE).trim();
  // also when the check is stopped by Ctrl-C (film-check.mjs exits on it)
  const shutDown = () => simctl('shutdown', udid);
  process.once('exit', shutDown);
  simctl('boot', udid);
  try {
    simctl('bootstatus', udid);
    // the same clock and full bars on every film, and light mode
    simctl('status_bar', udid, 'override', '--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100');
    simctl('ui', udid, 'appearance', 'light');
    return await film(udid);
  } finally {
    process.off('exit', shutDown);
    shutDown();
  }
}

/**
 * Runs in the page, on the home screen at `/en?film=<Book>`: taps that Cover once a film is recording, waits until the
 * Book lies open, taps the back button, waits for the Shelf. `/__film/…` tells the check of each step.
 */
function tapThrough(FILM, SPEED) {
  const book = new URLSearchParams(location.search).get('film');
  if (book === null) return;
  const timer = window.setTimeout; // the browser's own, not `slowDown`'s
  const wait = (ms) => new Promise((r) => timer(r, ms));
  const tell = (step) => fetch(`${FILM}/${step}`, { method: 'POST' });
  const until = async (found) => {
    for (const from = Date.now(); Date.now() - from < 20_000; await wait(50)) if (found()) return;
    throw new Error('it never came');
  };
  /** From here on the page's motions and timers run at SPEED: what moves creeps, and what jumps still takes one frame. */
  const slowDown = () => {
    window.setTimeout = (f, ms = 0, ...args) => timer(f, ms / SPEED, ...args);
    const slow = () => {
      for (const a of document.getAnimations()) if (a.playbackRate === 1) a.playbackRate = SPEED;
    };
    const everyFrame = () => (slow(), requestAnimationFrame(everyFrame));
    requestAnimationFrame(everyFrame);
    // the Opening's before their first frame is painted: slowed after it, they would jump back
    const start = Document.prototype.startViewTransition;
    Document.prototype.startViewTransition = function (...args) {
      const transition = start.apply(this, args);
      transition.ready.then(slow, () => {});
      return transition;
    };
  };
  const run = async () => {
    const cover = (li) => li.querySelector('a[href*="/books/"]'); // its first link; the Title may be another
    await until(() => document.querySelector('.shelf > li'));
    const covers = [...document.querySelectorAll('.shelf > li')].map(cover);
    await wait(4000); // the Shelf idle, its preload in, as a Visitor looks before a tap
    await tell(`ready?books=${covers.length}`); // answered once the film records
    await wait(700);
    covers[book].scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'center' });
    await wait(700);
    await tell('open');
    slowDown();
    covers[book].click();
    // the curl has drawn: a Visitor can Turn
    await until(() => document.querySelector('.phone-turns button:last-of-type:not([aria-disabled=true], [disabled])'));
    await wait(1500);
    await tell('close');
    document.querySelector('.phone-back').click();
    await until(() => document.querySelector('.shelf')?.checkVisibility());
    await wait(1000 / SPEED); // the shrinking takes 0.42 s, and the bars' colours a little longer
    await tell('done');
  };
  run().catch((e) => tell(`failed?why=${encodeURIComponent(e.message)}`));
}

/**
 * Serves the release build in `root` on `port` with `tapThrough` in its pages; `on(step, query)` answers a step, and
 * `failed(error)` hears of a request that could not be answered.
 */
export function filmServer(root, port, { on, failed }) {
  const rules = parseHeaders(readFileSync(join(root, '_headers'), 'utf8'));
  const script = `<script>(${tapThrough})(${JSON.stringify(FILM)}, ${SPEED})</script></body>`;
  const answer = async (req, res) => {
    const { pathname, search, searchParams } = new URL(req.url, 'http://x');
    if (pathname.startsWith(`${FILM}/`)) {
      await on(pathname.slice(FILM.length + 1), searchParams);
      return res.writeHead(204).end();
    }
    const { status, headers, file } = responseFor(root, rules, pathname, search);
    if (!file) return res.writeHead(status, headers).end();
    const body = readFileSync(file);
    res.writeHead(status, headers);
    res.end(file.endsWith('.html') ? body.toString().replace('</body>', () => script) : body);
  };
  const server = createServer((req, res) => {
    answer(req, res).catch((e) => {
      res.destroy();
      failed(e);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve(server));
  });
}

/** Films the Simulator's screen into `file`: resolves once it records, to `{ started, stop }`. */
export async function record(udid, file) {
  const film = spawn('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec=h264', '--force', file], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const ended = new Promise((r) => film.once('exit', r));
  await new Promise((resolve, reject) => {
    film.stderr.on('data', (said) => String(said).includes('Recording started') && resolve());
    void ended.then((code) => reject(new Error(`the recording stopped by itself (exit ${code})`)));
  });
  const started = Date.now();
  return {
    started,
    stop: async () => {
      film.kill('SIGINT');
      await ended;
    },
  };
}

/** Films Book `book` (from 0) opening and closing into `file`: `{ books, open, close }`, the taps in s from its start. */
export async function filmBook({ udid, port, root, book, file }) {
  let film;
  const at = {};
  let books;
  let finish;
  const finished = new Promise((resolve, reject) => (finish = { resolve, reject }));
  const on = async (step, query) => {
    if (step === 'ready') {
      books = Number(query.get('books'));
      film = await record(udid, file);
    } else if (step === 'failed') finish.reject(new Error(query.get('why')));
    else if (step === 'done') finish.resolve();
    else at[step] = (Date.now() - film.started) / 1000;
  };
  // a file error names the file, and so a Book's slug: only its code is told
  const failed = (e) => finish.reject(e.code ? new Error(`the site was not served (${e.code})`) : e);
  const server = await filmServer(root, port, { on, failed }).catch((e) => {
    throw new Error(`no server on port ${port} (${e.code ?? e}): set FILM_PORT to a free one`);
  });
  const late = setTimeout(() => finish.reject(new Error('Safari did not finish in 90 s')), 90_000);
  try {
    simctl('openurl', udid, `http://localhost:${port}/en?film=${book}`);
    await finished;
  } catch (e) {
    throw new Error(`Book ${book + 1}: ${e.message}`);
  } finally {
    clearTimeout(late);
    await film?.stop();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
  return { books, ...at };
}
