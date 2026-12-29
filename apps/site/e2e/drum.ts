import { expect, type Page } from './test';

declare global {
  interface Window {
    /** The drum's turn now, in quarter turns (1: the next Book, -1: the one before), or null while it stands. */
    drumTurn(): number | null;
    /** The side of the Book that lay in front before the drum turned, and of the one that comes. */
    drumSides(): { from: Element; to: Element | undefined };
  }
}

/** The Switch's drum while it turns, or a finger holds it. */
export const TURNING_DRUM = '.book-main[data-switching] .book-drum';
/** The still picture of the Book in front, under the canvas. */
export const STILL = '.drum-face[data-front] > *';

/**
 * Gives the page `drumTurn` and `drumSides`, read from what is on the sides themselves: their animation (`drumPath`) while
 * they turn by themselves, their style while a finger holds them. Call it before the page loads.
 */
export const readDrum = (page: Page) =>
  page.addInitScript((turning) => {
    const sides = () => [...document.querySelectorAll<HTMLElement>('.drum-face')];
    const quarters = (transform: unknown) =>
      Number(/rotateX\((-?[\d.e-]+)deg\)/.exec(String(transform))?.[1] ?? 0) / 90;
    let lay = 0;
    const watch = () => {
      if (!document.querySelector(turning))
        lay = Math.max(
          0,
          sides().findIndex((side) => 'front' in side.dataset),
        );
      requestAnimationFrame(watch);
    };
    watch();
    window.drumTurn = () => {
      if (!document.querySelector(turning)) return null;
      const from = sides()[lay]!;
      const effect = from.getAnimations()[0]?.effect as KeyframeEffect | undefined;
      const part = effect?.getComputedTiming().progress;
      if (!effect || typeof part !== 'number') return from.style.transform ? quarters(from.style.transform) : null;
      const keys = effect.getKeyframes();
      const at = part * (keys.length - 1);
      const [a, b] = [quarters(keys[Math.floor(at)]!.transform), quarters(keys[Math.ceil(at)]!.transform)];
      return a + (b - a) * (at % 1);
    };
    window.drumSides = () => {
      const all = sides();
      const from = all[lay]!;
      const others = all.filter((side) => side !== from);
      const to = others.find((side) => 'front' in side.dataset) ?? others.find((side) => side.style.opacity === '1');
      return { from, to };
    };
  }, TURNING_DRUM);

/**
 * A Switch has landed: the drum stands, and the canvas has the Book's Pages in and shows. In CI's software WebGL that takes
 * seconds, at times over 20, so 40 (#251). Also true before a Switch begins: check the address, the Title or the counter first, which show the
 * new Book while the drum still turns (#220).
 */
export const landed = async (page: Page) => {
  await expect(page.locator(TURNING_DRUM)).toHaveCount(0, { timeout: 40_000 });
  await expect(page.locator('.book-view, .phone-view').filter({ visible: true })).toBeVisible({ timeout: 40_000 });
};

/** No Switch, and no Sheet in flight: the still picture shows under the canvas again. */
export const liesStill = async (page: Page) => {
  await landed(page);
  await expect(page.locator('.book-drum[data-sheet-turns]')).toHaveCount(0, { timeout: 20_000 });
};

/** Press the mouse on the Book at (x, y), fractions of its box; returns a mover to other points of that box. */
export const pressAt = async (page: Page, x: number, y: number) => {
  const b = (await page.locator('.book-view:visible').boundingBox())!;
  const at = (x: number, y: number) => [b.x + b.width * x, b.y + b.height * y] as const;
  await page.mouse.move(...at(x, y));
  await page.mouse.down();
  // few steps: each waits for a frame, ~1 s in CI's software WebGL (#276)
  return (x: number, y: number, steps = 3) => page.mouse.move(...at(x, y), { steps });
};

/**
 * One trackpad gesture over the Book: its wheel events ([deltaX, deltaY], px) 16 ms apart, as a trackpad stamps them.
 * Through CDP with explicit timestamps: `page.mouse.wheel` stamps each event when it is sent, and under load (the next
 * Book loading) its gaps grow past the idle time and the tail would look like new gestures. Over `.book-main`: the viewer
 * hides during a Switch, and waiting for it would hold a gesture until the drum stands. Stamped from `t0` (s); Chrome
 * holds an event stamped in the future until then.
 */
export const wheelSwipe = async (page: Page, events: (readonly [number, number])[], t0 = Date.now() / 1000) => {
  const b = (await page.locator('.book-main:visible').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  for (const [i, [deltaX, deltaY]] of events.entries()) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: b.x + b.width / 2,
      y: b.y + b.height / 2,
      deltaX,
      deltaY,
      timestamp: t0 + i * 0.016,
    });
  }
  await cdp.detach();
};

/** When a swipe is a new one (s): well after any before it. Within 400 ms, the same way, it is the last one's momentum. */
export const afterPause = () => Date.now() / 1000 + 0.5;
