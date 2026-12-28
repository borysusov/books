// What the film check (#491, ADR-0009) calls a flash. A film is a list of frames, `{ t, cells }`: the time in s and the
// mean colour of every area, COLUMNS in a row, three bytes each. The motions run at quarter speed on it (film-safari.mjs),
// so what moves or fades changes an area little by little, and only a real jump changes many areas in one frame.

/** Areas across the screen: 25 px of an iPhone's 1206, small enough for an edge to be a thin line of them. */
export const COLUMNS = 48;
/** A step or a shade under this many levels of 255 is no flash. */
const LEVELS = 20;
/** The most an area changes from one frame to the next in a gradual change. */
const GRADUAL = 12;
/** A jump that goes again later than this many s is a change, not a blink. */
const BLINK = 0.5;
/** The rows, of the film's 104, under the clock and behind Safari's address: its frosted glass takes on what passes there. */
const GLASS = { top: 4 / 104, bottom: 11 / 104 };
/** A shade changes all over: every area of it by this many levels in DRIFT s. An edge that passes changes only its line. */
const DRIFTS = 2;
const DRIFT = 0.1;
/**
 * This many s after a motion began its last steps are tiny, at quarter speed: the Opening takes 3.6 s and its Cover is open
 * after 2.4 (`OPENING` in book-layer.ts), the way back takes 2.6 and lands softly. A jump then is a `pop`.
 */
const LATE = { open: 2.7, close: 2.2 };
/** Before the page script's own times: a film's clock runs up to 0.6 s behind once the screen has stood still. */
const LEAD = { open: 0.3, close: 0.8 };
/**
 * The part of the screen a flash covers at least, in whole patches: between what the two sides of #484 show on the real
 * Books, at most 0.6% and at least 2.4% (ADR-0009).
 */
const PART = 0.012;
/** A film with fewer frames than this in the first second of a motion has lost too many to show a jump. */
const FRAMES = 12;
/** The site's background (`--background` in packages/ui), as a film shows it: within NEAR levels. */
const PINK = [255, 216, 220];
const NEAR = 6;

/** The part of the screen that whole patches of 3 × 3 areas in `areas` cover: a line of areas has none. */
function patches(areas, count) {
  const covered = new Set();
  for (const i of areas) {
    const x = i % COLUMNS;
    if (x === 0 || x === COLUMNS - 1) continue;
    const patch = [-COLUMNS, 0, COLUMNS].flatMap((dy) => [i + dy - 1, i + dy, i + dy + 1]);
    if (patch.every((area) => areas.has(area))) for (const area of patch) covered.add(area);
  }
  return covered.size / count;
}

/** The largest of `groups` (frame → areas) by its patches: `{ frame, part }`. */
function largest(groups, count) {
  let top = { frame: undefined, part: 0 };
  for (const [frame, areas] of groups) {
    const part = patches(areas, count);
    if (part > top.part) top = { frame, part };
  }
  return top;
}

const add = (groups, key, area) => {
  if (!groups.has(key)) groups.set(key, new Set());
  groups.get(key).add(area);
};

/** Jumps that come in one frame and go in one frame, the same areas both times. */
function blinks(frames, count) {
  const groups = new Map(); // `came * length + went` → areas
  const length = frames.length;
  for (let area = 0; area < count; area++)
    for (let c = area * 3; c < area * 3 + 3; c++)
      for (let came = 1; came < length; came++) {
        const step = frames[came].cells[c] - frames[came - 1].cells[c];
        if (Math.abs(step) < LEVELS) continue;
        for (let went = came + 1; went < length && frames[went].t - frames[came].t <= BLINK; went++) {
          const back = frames[went - 1].cells[c] - frames[went].cells[c];
          if (Math.abs(back) >= LEVELS && Math.sign(back) === Math.sign(step)) add(groups, came * length + went, area);
        }
      }
  // a Mac that stalls loses frames: then the whole picture jumps, and a few areas happen to jump back with it
  const jumped = Array.from({ length }, (_, n) => (n ? patches(jumps(frames, n), count) : 0));
  let top = { frame: undefined, part: 0 };
  for (const [key, areas] of groups) {
    const [came, went] = [Math.floor(key / length), key % length];
    const part = patches(areas, count);
    if (part > top.part && part >= Math.max(jumped[came], jumped[went]) / 2) top = { frame: came, part };
  }
  return { kind: 'blink', ...top };
}

/**
 * Areas that turn darker or lighter than they start and end, and than the open Page's own top and bottom, which the
 * screen fades through: followed from the home screen's side of the motion (`opening`: forwards, else backwards from its
 * end) as long as they change gradually, so what a moving picture covers is left out.
 */
function shades(frames, count, opening) {
  const groups = new Map(); // frame → areas
  const [first, last] = [frames[0].cells, frames.at(-1).cells];
  const page = opening ? last : first;
  const order = frames.map((_, n) => (opening ? n : frames.length - 1 - n));
  // the frame DRIFT s before each, in that order
  const before = order.map((n, i) => {
    let j = i;
    while (j > 0 && Math.abs(frames[n].t - frames[order[j]].t) < DRIFT) j--;
    return order[j];
  });
  const rows = count / COLUMNS;
  const clear = [Math.round(rows * GLASS.top), rows - Math.round(rows * GLASS.bottom)].map((row) => row * COLUMNS);
  for (let area = clear[0]; area < clear[1]; area++)
    for (let c = 0; c < 3; c++) {
      const at = area * 3 + c;
      // beside the clock, and in the last row: nothing but the bars' colour there
      const ends = [first[at], last[at], page[(COLUMNS + 1) * 3 + c], page[(count - COLUMNS + 1) * 3 + c]];
      const [low, high] = [Math.min(...ends), Math.max(...ends)];
      for (let i = 1; i < order.length; i++) {
        const now = frames[order[i]].cells[at];
        if (Math.abs(now - frames[order[i - 1]].cells[at]) > GRADUAL) break;
        const outside = Math.max(low - now, now - high) >= LEVELS;
        if (outside && Math.abs(now - frames[before[i]].cells[at]) >= DRIFTS) add(groups, order[i], area);
      }
    }
  return { kind: 'shade', ...largest(groups, count) };
}

/** The areas that jump between a frame and the one before it. */
function jumps(frames, n) {
  const areas = new Set();
  const [before, now] = [frames[n - 1].cells, frames[n].cells];
  for (let i = 0; i < now.length; i++) if (Math.abs(now[i] - before[i]) >= LEVELS) areas.add(Math.floor(i / 3));
  return areas;
}

/** The first frame of a motion, where a hundredth of the screen has jumped or an edge moves; undefined on a still film. */
const begins = (frames, count) => {
  const n = frames.findIndex((_, i) => i > 0 && jumps(frames, i).size >= count / 100);
  return n < 0 ? undefined : n;
};

/** What jumps into view, or out of it, when the motion is all but over. */
function pops(frames, count, late) {
  const start = begins(frames, count);
  const groups = new Map();
  for (let n = 1; n < frames.length; n++)
    if (start !== undefined && frames[n].t - frames[start].t >= late) groups.set(n, jumps(frames, n));
  return { kind: 'pop', ...largest(groups, count) };
}

/** Each kind of flash at its largest in a film of one motion, whatever its size: `flashes` without its bound. */
function measured(frames, { opening }) {
  const count = frames[0].cells.length / 3;
  return [blinks(frames, count), shades(frames, count, opening), pops(frames, count, opening ? LATE.open : LATE.close)];
}

/**
 * The flashes in a film of one motion, from a still screen to a still screen: `{ kind, frame, part }` each, `frame` the
 * one that shows it best and `part` the part of the screen it covers. A `blink` jumps there and back; a `shade` is darker
 * or lighter than both ends; a `pop` is what was missing until the motion was over.
 */
export const flashes = (frames, { opening }) => measured(frames, { opening }).filter(({ part }) => part >= PART);

/** Whether the screen's top and bottom rows of areas have the site's pink, in one frame of an open Book. */
export function pinkStrips(cells) {
  const rows = cells.length / 3 / COLUMNS;
  const pink = (row) => {
    let areas = 0;
    for (let i = row * COLUMNS; i < (row + 1) * COLUMNS; i++)
      if (PINK.every((v, c) => Math.abs(cells[i * 3 + c] - v) <= NEAR)) areas++;
    return areas > COLUMNS / 2; // the clock and Safari's buttons cover some
  };
  return { top: pink(1), bottom: pink(rows - 1) };
}

/**
 * What stands out on the film of a Book that was opened `open` s and closed `close` s after its start: `{ motion, kind,
 * frame, part }` each, `frame` counted from the film's first. Throws on a film that can't tell: a motion is not on it, or
 * too few of its frames are.
 */
export function judge(frames, { open, close }) {
  const cut = frames.findLastIndex(({ t }) => t < close - LEAD.close);
  const from = frames.findLastIndex(({ t }) => t < open - LEAD.open);
  const found = [];
  for (const [motion, first, last] of [
    ['opening', Math.max(0, from), cut],
    ['closing', cut, frames.length - 1],
  ]) {
    const part = frames.slice(first, last + 1);
    const start = part.length ? begins(part, part[0].cells.length / 3) : undefined;
    if (start === undefined) throw new LostFrames(`the ${motion} is not on the film`);
    const seen = part.filter(({ t }) => t >= part[start].t && t < part[start].t + 1).length;
    if (seen < FRAMES) throw new LostFrames(`the film has only ${seen} frames of the ${motion}'s first second`);
    for (const flash of flashes(part, { opening: motion === 'opening' }))
      found.push({ motion, ...flash, frame: first + flash.frame });
  }
  const strips = pinkStrips(frames[cut].cells);
  for (const side of ['top', 'bottom'])
    if (strips[side]) found.push({ motion: 'open', kind: `pink ${side}`, frame: cut });
  return found;
}

/** A film the check can't judge, as the Mac was too busy to record it whole. */
export class LostFrames extends Error {}
