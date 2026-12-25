/**
 * True on text that scrolls by itself (a `[data-scrolls]` box with more in it than shows, such as a small End card's):
 * a vertical gesture there is the text's, and neither Turns nor Switches (#439).
 */
export function scrollsText(target: EventTarget | null): boolean {
  const box = (target as Element | null)?.closest?.('[data-scrolls]');
  return !!box && box.scrollHeight > box.clientHeight && getComputedStyle(box).overflowY === 'auto';
}

const WHEEL_IDLE_MS = 150; // a wheel gap this long, before a step, ends a gesture
const WHEEL_OVER_MS = 400; // and one this long also after it: momentum has shorter gaps, on a busy main thread
// during momentum a speed over twice the lowest since it began to fall plus this many px a frame is a new swipe (tail jitter is ~1 px)
const WHEEL_RISE_PX = 4;
const FRAME_MS = 16; // speeds are in px per 16 ms
const WINDOW_MS = 100; // the speed is the distance over this long

/**
 * One wheel / trackpad gesture along one axis: `low` is the lowest speed since it began to fall after the last step
 * (Infinity while a swipe still speeds up past it, #187), `last` the speed before, `recent` the last events' [time, |delta|].
 */
export type WheelGesture = {
  acc: number;
  t: number;
  done: boolean;
  low: number;
  last: number;
  recent: [number, number][];
};

export const wheelGesture = (): WheelGesture => ({
  acc: 0,
  t: -Infinity,
  done: false,
  low: Infinity,
  last: 0,
  recent: [],
});

/**
 * A wheel event's delta along the gesture's axis (CSS px, ms): ±1 once per swipe, when |Σdelta| passes `threshold`;
 * later events, momentum included, give 0. A new swipe starts after an idle gap (a longer one after the step), on a reversal, or on a
 * clear rise: momentum only decays, and a swipe made during it brings no idle gap (#155), so a speed well above the
 * lowest of the decay is a new swipe. The speed is the distance over the last 100 ms, not one event's delta: on a busy
 * main thread Chromium merges wheel events into one whose delta is their sum, at uneven times (#196).
 * Shared by Turns (deltaX) and Switches (deltaY).
 */
export function wheelStep(w: WheelGesture, d: number, time: number, threshold: number): -1 | 0 | 1 {
  w.recent = w.recent.filter(([t]) => t > time - WINDOW_MS);
  w.recent.push([time, Math.abs(d)]);
  const dist = w.recent.reduce((s, [, x]) => s + x, 0);
  const a = (dist * FRAME_MS) / WINDOW_MS;
  if (time - w.t > (w.done ? WHEEL_OVER_MS : WHEEL_IDLE_MS) || d * w.acc < 0) {
    w.acc = 0;
    w.done = false;
  } else if (w.done && a > 2 * w.low + WHEEL_RISE_PX) {
    // the 100 ms speed shows a rise a few events late: the new swipe starts with the distance already in the window
    w.acc = Math.sign(d) * (dist - Math.abs(d));
    w.done = false;
  }
  w.t = time;
  if (a < w.last) w.low = Math.min(w.low, a);
  w.last = a;
  if (w.done) return 0;
  w.acc += d;
  if (Math.abs(w.acc) < threshold) return 0;
  w.done = true;
  w.low = Infinity;
  return w.acc > 0 ? 1 : -1;
}

const AXIS_PX = 20; // a swipe's direction is known once it has gone this far: its first events may lean the wrong way
const SWIPE_PX = 60; // past the 40 px that Turn or Switch
// this far clearly across a swipe within WINDOW_MS is a new one: no drift goes so far, and less would neither Turn nor Switch
const ACROSS_PX = 40;
const CLEARLY = 2; // times as far across as along: a crooked swipe's events lean up to 1.6 times (#426)

/** What a wheel event adds to its swipe, along the swipe's axis (CSS px); no axis while it has hardly moved. */
export type Swiped = { axis: 'x' | 'y' | null; d: number };

/**
 * The axis of the swipe a wheel event belongs to, decided once, near its start, and kept to the end of its momentum: a
 * vertical swipe drifts sideways, and judged event by event that drift Turned a Page (#426). A new swipe, after an idle
 * gap or on a clear rise of the speed (`wheelStep`), decides anew. So does one clearly across the momentum of the last,
 * which may still be faster than it: a swipe that opens a Book right after a Switch. The event that decides brings the
 * way gone before it.
 */
export function swipeAxes(): (e: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'timeStamp'>) => Swiped {
  let axis: 'x' | 'y' | null = null;
  let [t, low, last, x, y, gone] = [-Infinity, Infinity, 0, 0, 0, 0];
  let recent: [t: number, dx: number, dy: number][] = [];
  /** The last events in a row clearly across the axis, all one way. */
  let across: [t: number, d: number][] = [];
  // the Book and the screen round it both ask about one event
  const asked = new WeakMap<object, Swiped>();
  return (e) => {
    const known = asked.get(e);
    if (known) return known;
    const k = e.deltaMode === 1 ? 16 : 1; // lines → px
    const [dx, dy, now] = [e.deltaX * k, e.deltaY * k, e.timeStamp];
    const idle = now - t > WHEEL_IDLE_MS;
    recent = idle ? [] : recent.filter(([at]) => at > now - WINDOW_MS);
    recent.push([now, Math.abs(dx), Math.abs(dy)]);
    const way = (i: 1 | 2) => recent.reduce((sum, r) => sum + r[i], 0);
    const speed = (Math.max(way(1), way(2)) * FRAME_MS) / WINDOW_MS;
    // events come unevenly: a dip before the swipe has gone its way is no end of it
    if (idle || (gone >= SWIPE_PX && speed > 2 * low + WHEEL_RISE_PX)) {
      axis = null;
      [low, last, x, y, gone] = [Infinity, 0, 0, 0, 0];
    }
    gone += Math.max(Math.abs(dx), Math.abs(dy));
    if (gone >= SWIPE_PX && speed < last) low = Math.min(low, speed);
    [last, t] = [speed, now];
    let d = axis === 'x' ? dx : dy;
    const [along, over] = axis === 'x' ? [dx, dy] : [dy, dx];
    if (!axis || Math.abs(over) <= CLEARLY * Math.abs(along)) across = [];
    else {
      across = across.filter(([at, was]) => at > now - WINDOW_MS && was * over > 0);
      across.push([now, over]);
      const way = across.reduce((sum, [, v]) => sum + v, 0);
      if (across.length > 1 && Math.abs(way) >= ACROSS_PX) {
        axis = axis === 'x' ? 'y' : 'x';
        d = way;
        // the last swipe's speed is not this one's
        recent = recent.slice(-across.length);
        [low, last, gone] = [Infinity, 0, Math.abs(way)];
        across = [];
      }
    }
    if (!axis) {
      [x, y] = [x + dx, y + dy];
      if (Math.max(Math.abs(x), Math.abs(y)) >= AXIS_PX) axis = Math.abs(x) > Math.abs(y) ? 'x' : 'y';
      d = axis === 'x' ? x : axis === 'y' ? y : 0;
    }
    const swiped = { axis, d };
    asked.set(e, swiped);
    return swiped;
  };
}

/** The page's one swipe, for the Turns and the Switches together. */
export const swipeAxis = swipeAxes();

/**
 * The page's one sideways swipe, for every viewer and for the screen while a cube stands in for one: a swipe the screen
 * took must not Turn again with its momentum in the viewer that comes next.
 */
export const turnSwipe = wheelGesture();
