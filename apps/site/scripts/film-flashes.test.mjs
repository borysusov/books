import { describe, expect, it } from 'vitest';
import { COLUMNS, flashes, judge, pinkStrips } from './film-flashes.mjs';

const ROWS = 20;
const PINK = [255, 216, 220];
const SKY = [200, 235, 250];
const DARK = [0, 80, 80];
const mix = (a, b, x) => a.map((v, i) => v + (b[i] - v) * x);
/** A film at 60 frames a second: `colour(x, y, s)` is an area's colour, `s` going from 0 to 1 over the 100 frames of the motion. */
const film = (colour, { still = 20, moving = 100 } = {}) =>
  Array.from({ length: still + moving + still }, (_, n) => {
    const s = Math.min(1, Math.max(0, (n - still) / moving));
    const cells = [];
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLUMNS; x++) cells.push(...colour(x, y, s, n).map(Math.round));
    return { t: n / 60, cells: Uint8Array.from(cells) };
  });
const kinds = (frames, opening = true) => flashes(frames, { opening }).map((f) => f.kind);
const inside = (x, y) => x > 10 && x < 30 && y > 5 && y < 15;

describe('flashes', () => {
  it('finds a jump that comes and goes, and names its frame', () => {
    const [flash, ...rest] = flashes(
      film((x, y, s, n) => (n >= 60 && n < 63 && inside(x, y) ? SKY : DARK)),
      { opening: true },
    );
    expect(flash).toMatchObject({ kind: 'blink', frame: 60 });
    expect(flash.part).toBeGreaterThan(0.1);
    expect(rest).toEqual([]);
  });

  it('finds a jump that comes and goes in the middle of a gradual change', () => {
    expect(kinds(film((x, y, s, n) => (n === 70 && inside(x, y) ? DARK : mix(PINK, SKY, s))))).toEqual(['blink']);
  });

  it('finds none in a gradual change', () => {
    expect(kinds(film((x, y, s) => mix(PINK, SKY, s)))).toEqual([]);
    expect(
      kinds(
        film((x, y, s) => mix(SKY, DARK, s)),
        false,
      ),
    ).toEqual([]);
  });

  it('finds none in a change that comes at once and stays', () => {
    expect(kinds(film((x, y, s) => (s > 0.3 ? DARK : PINK)))).toEqual([]);
  });

  it('finds none where a picture grows over the screen, or shrinks and leaves it', () => {
    const cover = (part) => (x, y) => Math.abs(x - 24) < 24 * part && Math.abs(y - 10) < 10 * part;
    expect(kinds(film((x, y, s) => (cover(s)(x, y) ? SKY : mix(PINK, SKY, s))))).toEqual([]);
    // dark over a light screen that ends light: an area it leaves was dark only while it passed
    const shrinks = film((x, y, s) => (s && cover(1 - s * 0.6)(x, y) ? DARK : mix(SKY, PINK, s)));
    expect(kinds(shrinks, false)).toEqual([]);
  });

  it('finds a screen that turns darker than it starts and ends', () => {
    const darker = mix(PINK, [0, 0, 0], 0.25);
    const opening = film((x, y, s) => (y < 10 - 10 * s ? mix(PINK, darker, s) : SKY));
    expect(kinds(opening)).toEqual(['shade']);
    // closing: dark at once, then slowly back
    const closing = film((x, y, s) => (s ? mix(darker, PINK, s) : SKY));
    expect(kinds(closing, false)).toEqual(['shade']);
  });

  it("finds none in Safari's glass, under the clock and behind the address", () => {
    const tinted = (x, y, s) => mix(PINK, y < 1 || y > 17 ? DARK : PINK, 1 - Math.abs(2 * s - 1));
    expect(kinds(film(tinted, { moving: 160 }))).toEqual([]);
  });

  it('finds none where a film that lost frames jumps on, and a few areas jump back with it', () => {
    // the Cover over the Page, then at once a smaller one: only what lies between the two jumps back
    const stalled = (x, y, s, n) => {
      if (n < 60) return SKY;
      if (n < 63) return x < 40 ? DARK : SKY;
      return x < 30 ? [0, 40, 40] : SKY;
    };
    expect(kinds(film(stalled), false)).toEqual([]);
  });

  it('finds what is missing until the motion is over', () => {
    const cover = (x, y, s) => x > 20 * s && x < 48 - 20 * s && y > 8 * s;
    const closing = (x, y, s) => (s > 0 && !cover(x, y, s) ? (s === 1 && y < 5 && x < 15 ? DARK : PINK) : SKY);
    expect(kinds(film(closing, { moving: 160 }), false)).toEqual(['pop']);
  });

  it('finds none where a Cover still swings after the first second', () => {
    const cover = (x, y, s) => (x < 40 - 30 * s ? DARK : SKY);
    expect(kinds(film((x, y, s) => cover(x, y, Math.floor(s * 8) / 8), { moving: 160 }))).toEqual([]);
  });

  it('leaves out a change too faint to be a flash', () => {
    expect(kinds(film((x, y, s, n) => (n === 60 ? mix(SKY, [0, 0, 0], 0.06) : SKY)))).toEqual([]);
    const faint = mix(PINK, [0, 0, 0], 0.06);
    expect(kinds(film((x, y, s) => mix(PINK, faint, 1 - Math.abs(2 * s - 1))))).toEqual([]);
  });

  it('leaves out what goes back later than half a second', () => {
    expect(kinds(film((x, y, s, n) => (n >= 40 && n < 80 && inside(x, y) ? SKY : DARK)))).toEqual([]);
  });

  it('leaves out what is smaller than a patch: the edge of a moving picture', () => {
    expect(kinds(film((x, y, s, n) => (n === 60 && x < 2 ? DARK : SKY)))).toEqual([]);
  });
});

describe('pinkStrips', () => {
  const still = (colour) => film(colour, { still: 0, moving: 1 })[0].cells;

  it("finds the site's pink above and below the Page", () => {
    // the clock and the buttons are not pink
    const page = still((x, y) => ((y > 2 && y < 17) || (x > 4 && x < 12) ? DARK : PINK));
    expect(pinkStrips(page)).toEqual({ top: true, bottom: true });
    expect(pinkStrips(still((x, y) => (y < 17 ? DARK : PINK)))).toEqual({ top: false, bottom: true });
  });

  it('finds none where the bars have the colours of the Page, or the pink is inside it', () => {
    expect(pinkStrips(still((x, y) => (inside(x, y) || x < 10 ? PINK : SKY)))).toEqual({ top: false, bottom: false });
  });
});

describe('judge', () => {
  const DARKER = mix(PINK, [0, 0, 0], 0.25);
  /** Opened at 1.3 s, closed at 4.3 s: the home screen, the Page growing over it, and back, `home(s)` around the Page. */
  const book = ({ home = () => PINK, bars = SKY, every = 1 } = {}) =>
    Array.from({ length: 420 }, (_, n) => {
      const t = n / 60;
      const s = t < 4 ? Math.min(1, Math.max(0, (t - 1.5) / 1.5)) : Math.max(0, 1 - (t - 4) / 1.5);
      const cells = [];
      for (let y = 0; y < ROWS; y++)
        for (let x = 0; x < COLUMNS; x++) {
          const page = Math.abs(x - 24) < 25 * s && Math.abs(y - 10) < 11 * s;
          const bar = y < 2 || y === ROWS - 1;
          cells.push(...(bar ? mix(PINK, bars, s) : page ? SKY : home(s)).map(Math.round));
        }
      return { t, cells: Uint8Array.from(cells) };
    }).filter((_, n) => n % every === 0);
  const at = { open: 1.3, close: 4.3 };

  it('finds nothing where a Book opens and closes smoothly', () => {
    expect(judge(book(), at)).toEqual([]);
  });

  it('says in which motion a flash is, with its frame in the whole film', () => {
    const film = book();
    for (const n of [270, 271]) film[n].cells.fill(255);
    expect(judge(film, at)).toEqual([expect.objectContaining({ motion: 'closing', kind: 'blink', frame: 270 })]);
  });

  it('finds the home screen darkened around the Page, both ways', () => {
    const found = judge(book({ home: (s) => mix(PINK, DARKER, Math.min(1, 2 * s)) }), at);
    expect(found.map(({ motion, kind }) => `${motion} ${kind}`)).toEqual(['opening shade', 'closing shade']);
  });

  it("finds the site's pink beside the open Page", () => {
    const found = judge(book({ bars: PINK }), at);
    expect(found.map(({ motion, kind }) => `${motion} ${kind}`)).toEqual(['open pink top', 'open pink bottom']);
  });

  it('does not judge a film that lost its frames, or shows no motion', () => {
    expect(() => judge(book({ every: 6 }), at)).toThrow("only 10 frames of the opening's first second");
    const still = book().map(({ t }) => ({ t, cells: new Uint8Array(ROWS * COLUMNS * 3) }));
    expect(() => judge(still, at)).toThrow('the opening is not on the film');
  });
});
