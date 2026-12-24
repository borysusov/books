import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdRise } from './shelf-early';
import { guessBox, HOLD, loadInOrder, riseOver, TAP_HOLD } from './shelf-order';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A promise and its resolve and reject. */
const step = () => {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((...f) => ([resolve, reject] = f));
  return { promise, resolve, reject };
};
const tick = () => vi.advanceTimersByTimeAsync(0);

it.each([
  ['a phone', 390, 844, { w: 382, h: 756 }],
  ['a phone on its side', 844, 390, { w: 748, h: 346 }],
  ['a small window, wide and short', 512, 320, { w: 504, h: 232 }],
  ['a desktop', 1280, 800, { w: 1228, h: 629 }],
])('guesses the Book’s box beside the controls: %s (#437)', (_, innerWidth, innerHeight, box) => {
  vi.stubGlobal('innerWidth', innerWidth);
  vi.stubGlobal('innerHeight', innerHeight);
  const queries: Record<string, boolean> = {
    '(width >= 34rem) and (max-height: 499.98px)': innerWidth >= 544 && innerHeight < 500,
    '(width < 40rem), (max-height: 499.98px)': innerWidth < 640 || innerHeight < 500,
  };
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: queries[q] }));
  // a closed Book has the whole screen (#426)
  expect(guessBox()).toEqual({ ...box, room: { x: 0, y: 0, w: innerWidth, h: innerHeight } });
});

/** The loading order with every step in the test's hands. */
function order(tap?: string, hold?: number) {
  const [risen, graphics, one, two] = [step(), step(), step(), step()];
  const early: { tap?: string; onTap?: () => void } = { tap };
  const loadGraphics = vi.fn(() => graphics.promise);
  const three = step();
  const loadPictures = vi.fn((i: number) => [one, two, three][i]!.promise);
  const at: { pointed?: number } = {};
  const play = vi.fn();
  const stop = loadInOrder(
    early,
    {
      risen: risen.promise,
      graphics: loadGraphics,
      books: 3,
      pictures: loadPictures,
      pointed: () => at.pointed,
      held: () => 1, // the second Book
      play,
    },
    hold,
  );
  return { risen, graphics, one, two, three, at, early, loadGraphics, loadPictures, play, stop };
}

describe('the first visit’s loading order (#384)', () => {
  it('loads nothing while the Covers rise, then the graphics and the pictures, then the links open Books', async () => {
    const o = order();
    await tick();
    expect(o.loadGraphics).not.toHaveBeenCalled();
    expect(o.loadPictures).not.toHaveBeenCalled();
    o.risen.resolve();
    await tick();
    expect(o.loadGraphics).toHaveBeenCalledOnce();
    expect(o.loadPictures.mock.calls).toEqual([[0]]); // one Book after another
    o.graphics.resolve();
    o.one.resolve();
    o.two.resolve();
    await tick();
    expect(o.play).not.toHaveBeenCalled();
    o.three.resolve();
    await tick();
    expect(o.play).toHaveBeenCalledOnce();
  });

  it('with no tap waits as long as the line takes: the cap is a tap’s', async () => {
    const o = order();
    o.risen.resolve();
    await vi.advanceTimersByTimeAsync(10 * HOLD);
    expect(o.play).not.toHaveBeenCalled();
  });

  it('the Book pointed at loads next, and one pressed at once (#425)', async () => {
    const o = order();
    o.risen.resolve();
    await tick();
    o.at.pointed = 2;
    o.one.resolve();
    await tick();
    expect(o.loadPictures.mock.calls).toEqual([[0], [2]]);
    o.early.onTap!();
    await tick();
    expect(o.loadPictures.mock.calls).toEqual([[0], [2], [1]]);
  });

  it.each([
    ['long after the rise', undefined],
    ['on a Shelf shown again, with no rise', 0],
  ])('a tap %s still waits, TAP_HOLD at most (#425)', async (_, hold) => {
    const o = order(undefined, hold);
    o.risen.resolve();
    await vi.advanceTimersByTimeAsync(3 * HOLD);
    o.early.onTap!();
    await vi.advanceTimersByTimeAsync(TAP_HOLD - 1);
    expect(o.play).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(o.play).toHaveBeenCalledOnce();
  });

  it('a tap waits for the graphics and its own Book’s pictures, not the other Books’', async () => {
    const o = order();
    o.early.onTap!();
    o.risen.resolve();
    o.graphics.resolve();
    await tick();
    expect(o.play).not.toHaveBeenCalled();
    o.two.resolve();
    await tick();
    expect(o.play).toHaveBeenCalledOnce();
  });

  it('a tap waits at most HOLD from the rise’s end, however early it came', async () => {
    const o = order('/en/books/two');
    await vi.advanceTimersByTimeAsync(2 * HOLD); // still rising: let go now, the Opening would be what stops
    expect(o.play).not.toHaveBeenCalled();
    o.risen.resolve();
    await vi.advanceTimersByTimeAsync(HOLD - 1);
    expect(o.play).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(o.play).toHaveBeenCalledOnce();
  });

  it('the curl’s code failing to load holds no tap', async () => {
    const o = order('/en/books/two');
    o.risen.resolve();
    o.graphics.reject(new Error('offline'));
    o.two.resolve();
    await tick();
    expect(o.play).toHaveBeenCalledOnce();
  });

  it('once stopped (the Shelf is left) nothing more loads or plays', async () => {
    const o = order('/en/books/two');
    o.stop();
    o.risen.resolve();
    await vi.advanceTimersByTimeAsync(HOLD);
    expect(o.loadGraphics).not.toHaveBeenCalled();
    expect(o.play).not.toHaveBeenCalled();
    expect(o.early.onTap).toBeUndefined();
  });

  it('riseOver waits for the Covers’ rise alone, and also ends when it is cut short', async () => {
    const [cover, cut] = [step(), step()];
    const animations = [
      { animationName: 'shelf-rise', finished: cover.promise },
      { animationName: 'shelf-rise', finished: cut.promise },
      { animationName: 'other', finished: new Promise(() => {}) },
    ];
    const over = vi.fn();
    void riseOver({ getAnimations: () => animations } as unknown as Element).then(over);
    cover.resolve();
    await tick();
    expect(over).not.toHaveBeenCalled();
    cut.reject(new Error('the Shelf was hidden'));
    await tick();
    expect(over).toHaveBeenCalledOnce();
  });
});

describe('the rise waits for the Covers’ pictures (#384)', () => {
  /** The Shelf's list with a Cover on the screen and one past its edge. */
  function shelf({ timing = true, window = true } = {}) {
    let onScreen: (covers: unknown[]) => void = () => {};
    let paint: () => void = () => {};
    vi.stubGlobal(
      'PerformanceObserver',
      class {
        static supportedEntryTypes = timing ? ['element'] : [];
        constructor(seen: (list: unknown, self: unknown) => void) {
          this.tell = (covers) => seen({ getEntries: () => covers.map((element) => ({ element })) }, this);
        }
        tell: (covers: unknown[]) => void;
        observe({ type }: { type: string }) {
          if (type === 'element') onScreen = this.tell;
          else if (window) this.tell([]);
          else paint = () => this.tell([]);
        }
        disconnect() {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16));
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('innerWidth', 390);
    const [first, second] = [step(), step()];
    const waits = new Set(['data-wait']); // the page's HTML starts with it
    const cover = (left: number, s: typeof first) => ({
      getBoundingClientRect: () => ({ left }),
      decode: () => s.promise,
      closest: () => null,
    });
    const covers = [cover(40, first), cover(500, second)];
    holdRise({
      setAttribute: (k: string) => waits.add(k),
      removeAttribute: (k: string) => waits.delete(k),
      querySelectorAll: () => covers,
    } as unknown as Element);
    return {
      first,
      held: () => waits.has('data-wait'),
      draw: () => onScreen(covers.slice(0, 1)),
      paint: () => paint(),
    };
  }

  it('starts once those on the screen are decoded and drawn, unseen', async () => {
    const s = shelf();
    s.first.resolve();
    await tick();
    await vi.advanceTimersByTimeAsync(1900);
    expect(s.held()).toBe(true); // the GPU may still be building what it needs to draw them
    s.draw();
    expect(s.held()).toBe(false);
  });

  it('starts two frames after they are decoded in a browser that does not say when they are drawn', async () => {
    const s = shelf({ timing: false });
    s.first.resolve();
    await tick();
    expect(s.held()).toBe(true);
    await vi.advanceTimersByTimeAsync(32);
    expect(s.held()).toBe(false);
  });

  it('starts anyway when a picture fails, or after a second on a slow line', async () => {
    const failed = shelf();
    failed.first.reject(new Error('404'));
    await tick();
    expect(failed.held()).toBe(false);
    const slow = shelf();
    await vi.advanceTimersByTimeAsync(1000);
    expect(slow.held()).toBe(false);
    const undrawn = shelf();
    undrawn.first.resolve();
    await vi.advanceTimersByTimeAsync(2000);
    expect(undrawn.held()).toBe(false);
  });

  it('counts from the first frame on the screen: a browser just starting has no window yet (#395)', async () => {
    const [slow, undrawn] = [shelf({ window: false }), shelf({ window: false })];
    undrawn.first.resolve();
    await vi.advanceTimersByTimeAsync(3000);
    slow.paint();
    undrawn.paint();
    await vi.advanceTimersByTimeAsync(999);
    expect(slow.held()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect([slow.held(), undrawn.held()]).toEqual([false, true]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(undrawn.held()).toBe(false);
    const never = shelf({ window: false });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(never.held()).toBe(false);
  });
});
