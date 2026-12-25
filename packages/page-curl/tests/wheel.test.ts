import { afterEach, expect, it, vi } from 'vitest';
import { scrollsText, swipeAxes, wheelGesture, wheelStep } from '../src/core/wheel';

afterEach(() => vi.unstubAllGlobals());

/** Something in a `[data-scrolls]` box `height` px of text tall, 100 px of it showing. */
const inBox = (height: number, overflowY = 'auto') => {
  vi.stubGlobal('getComputedStyle', () => ({ overflowY }));
  const box = { scrollHeight: height, clientHeight: 100 };
  return { closest: (s: string) => (s === '[data-scrolls]' ? box : null) } as unknown as EventTarget;
};

it('text scrolls by itself only in a scroll box with more in it than shows (#439)', () => {
  expect(scrollsText(inBox(300))).toBe(true);
  expect(scrollsText(inBox(100))).toBe(false);
  expect(scrollsText(inBox(300, 'visible'))).toBe(false); // at a usual size nothing of the End card scrolls
  expect(scrollsText({ closest: () => null } as unknown as EventTarget)).toBe(false);
  expect(scrollsText({} as EventTarget)).toBe(false); // the window or the document
  expect(scrollsText(null)).toBe(false);
});

/** The axes of wheel events [ms, dx, dy], as one page hears them. */
const axes = (events: [number, number, number][]) => {
  const axis = swipeAxes();
  return events.map(([timeStamp, deltaX, deltaY]) => axis({ timeStamp, deltaX, deltaY, deltaMode: 0 }).axis);
};
const swipe = [2, 8, 20, 30, 24, 16, 10, 7, 5, 3, 2, 1, 1];

it('a swipe up or down that drifts sideways stays up or down to the end of its momentum (#426)', () => {
  // every third event leans sideways: 66 px of deltaX in all, where 40 Turn a Page
  const events = swipe.map((v, i) => [i * 16, i % 3 ? v * 0.4 : v * 1.6, v] as [number, number, number]);
  expect(new Set(axes(events).slice(3))).toEqual(new Set(['y']));
});

it('a sideways swipe that drifts up stays sideways, and its first pixels decide nothing', () => {
  const got = axes(swipe.map((v, i) => [i * 16, v, i > 6 ? v * 1.5 : 0]));
  expect(got[0]).toBeNull();
  expect(new Set(got.slice(3))).toEqual(new Set(['x']));
});

it('a new swipe decides anew: after a pause, or on a clear rise during the momentum', () => {
  const down = swipe.map((v, i) => [i * 16, 0, v] as [number, number, number]);
  const across = (from: number) => swipe.map((v, i) => [from + i * 16, v, 0] as [number, number, number]);
  expect(axes([...down, ...across(600)]).at(-1)).toBe('x');
  expect(axes([...down, ...across(13 * 16)]).at(-1)).toBe('x');
});

/** A flick on a trackpad at 60 Hz: the finger's own part, then momentum losing 7 % an event, `n` events of it. */
const flick = (n: number) => [4, 18, 45, 80, 95, ...Array.from({ length: n }, (_, i) => 90 * 0.93 ** i)];
/** A gentle swipe, 77 px of the finger's own. */
const gentle = [1, 4, 9, 13, 14, 12, 9, 7, 5, 3];

it.each([5, 15, 30, 45])(
  'a sideways swipe %i events into the momentum of one up or down Turns once, and the other way round Switches once',
  (n) => {
    const [first, second] = [flick(n), [...gentle, 2, 1, 1]];
    for (const [along, then] of [
      ['y', 'x'],
      ['x', 'y'],
    ] as const) {
      const axis = swipeAxes();
      const gestures = { x: wheelGesture(), y: wheelGesture() };
      const steps = { x: 0, y: 0 };
      [...first.map((v) => [along, v] as const), ...second.map((v) => [then, v] as const)].forEach(([way, v], i) => {
        const drift = v * 0.1;
        const [deltaX, deltaY] = way === 'x' ? [v, drift] : [drift, v];
        const s = axis({ timeStamp: i * 16, deltaX, deltaY, deltaMode: 0 });
        if (s.axis) steps[s.axis] += wheelStep(gestures[s.axis], s.d, i * 16, 40);
      });
      expect(steps).toEqual({ x: 1, y: 1 });
    }
  },
);

it('a swipe down that drifts sideways at the end of its decay, where both deltas are small, stays down (#426)', () => {
  const end = [
    ...[3, 2, 3, 2, 2, 1, 2, 1, 1, 1, 1, 1].map((dx, i) => [dx, i % 3 ? 0 : 1] as const),
    ...Array.from({ length: 30 }, (_, i) => [1, i % 2] as const),
  ];
  const events = [...flick(45).map((v) => [v * 0.3, v] as const), ...end];
  expect(new Set(axes(events.map(([dx, dy], i) => [i * 16, dx, dy])).slice(3))).toEqual(new Set(['y']));
  // and as a 120 Hz screen gets them
  expect(new Set(axes(events.map(([dx, dy], i) => [i * 8, dx, dy])).slice(3))).toEqual(new Set(['y']));
});

it('one event leaning far sideways in a swipe down is no new swipe (#426)', () => {
  const events = flick(20).map((v, i) => [i * 16, i === 8 ? v * 2.5 : 0, v] as [number, number, number]);
  expect(new Set(axes(events).slice(3))).toEqual(new Set(['y']));
});

it('tells the Book and the screen round it the same about one event', () => {
  const axis = swipeAxes();
  const e = { timeStamp: 0, deltaX: 1, deltaY: 30, deltaMode: 0 };
  expect([axis(e), axis(e)]).toEqual([
    { axis: 'y', d: 30 },
    { axis: 'y', d: 30 },
  ]);
});

it('no way is lost while the axis is open: the event that decides brings it', () => {
  const axis = swipeAxes();
  const got = [6, 9, 12, 5].map((deltaY, i) => axis({ timeStamp: i * 16, deltaX: 0, deltaY, deltaMode: 0 }));
  expect(got.map((s) => s.d)).toEqual([0, 0, 27, 5]);
});

it.each([16, 30, 45, 60, 80, 110, 140])(
  'crooked swipes up and down count once each, with an event every %i ms',
  (every) => {
    const axis = swipeAxes();
    const [across, along] = [wheelGesture(), wheelGesture()];
    const steps = { x: [] as number[], y: [] as number[] };
    let t = 0;
    for (const dir of [1, 1, -1, -1]) {
      [3, 9, 20, 26, 18, 9, 4, 2].forEach((v, i) => {
        const e = { timeStamp: (t += every), deltaX: i % 2 ? -v * 1.5 : v * 0.2, deltaY: dir * v, deltaMode: 0 };
        const s = axis(e);
        if (s.axis) steps[s.axis].push(wheelStep(s.axis === 'x' ? across : along, s.d, t, 40));
      });
      t += 1500;
    }
    expect(steps.x.filter(Boolean)).toEqual([]);
    expect(steps.y.filter(Boolean)).toEqual([1, 1, -1, -1]);
  },
);

/**
 * A macOS trackpad swipe, [ms, px] at 120 Hz: the finger's 110 ms up to `peak` px an event, then the momentum's decay, up
 * to `until` ms.
 */
const macSwipe = (peak: number, from = 0, until = 1800) => {
  const events: [number, number][] = [];
  for (let t = 0; t < until; t += 1000 / 120) {
    const speed =
      t < 70 ? Math.sin((Math.PI * t) / 140) ** 1.5 : t < 110 ? 1 - (t - 70) / 270 : 0.85 * Math.exp((110 - t) / 325);
    const d = Math.round(peak * speed);
    if (d) events.push([from + t, d]);
  }
  return events;
};
const stepTimes = (events: [number, number][]) => {
  const w = wheelGesture();
  return events.filter(([t, d]) => wheelStep(w, d, t, 40)).map(([t]) => t);
};

it.each([5, 15, 40, 80, 150])('one trackpad swipe of up to %i px an event steps once, momentum and all', (peak) => {
  expect(stepTimes(macSwipe(peak))).toHaveLength(1);
});

it.each([150, 300, 500].flatMap((at) => [0, 60].flatMap((rest) => [40, 80].map((peak) => [at, rest, peak] as const))))(
  'a second swipe %i ms after the first, the fingers at rest for %i ms before it, steps within ~0.1 s (%i px an event)',
  (at, rest, peak) => {
    const steps = stepTimes([...macSwipe(peak, 0, at - rest), ...macSwipe(peak, at)]);
    expect(steps).toHaveLength(2);
    expect(steps[1]! - at).toBeLessThan(110);
  },
);

it('a mouse wheel spun on, its notches 50 ms apart, steps once', () => {
  expect(stepTimes(Array.from({ length: 20 }, (_, i) => [i * 50, 100]))).toHaveLength(1);
});
