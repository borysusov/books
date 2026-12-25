import { expect, type Page } from './test';

declare global {
  interface Window {
    /** The cube's turn now, in quarter turns (1: the next Book, -1: the one before), or null while there is no cube. */
    cubeTurn(): number | null;
  }
}

/**
 * Gives the page `cubeTurn`, read from what is on the faces themselves: their animation (`cubePath`) while they turn by
 * themselves, their style while a finger holds them. One turned away has opacity 0. Call it before the page loads.
 */
export const readCube = (page: Page) =>
  page.addInitScript(() => {
    const pose = (el: HTMLElement) => {
      const quarters = (t: unknown) => Number(/rotateX\((-?[\d.e-]+)deg\)/.exec(String(t))?.[1] ?? 0) / 90;
      const effect = el.getAnimations()[0]?.effect as KeyframeEffect | undefined;
      const part = effect?.getComputedTiming().progress;
      if (!effect || typeof part !== 'number')
        return { turn: quarters(el.style.transform), shown: el.style.opacity === '1' };
      const keys = effect.getKeyframes();
      const at = part * (keys.length - 1);
      const [a, b] = [keys[Math.floor(at)]!, keys[Math.ceil(at)]!];
      const [x, y] = [quarters(a.transform), quarters(b.transform)];
      return { turn: x + (y - x) * (at % 1), shown: (at % 1 < 0.5 ? a : b).opacity === '1' };
    };
    let way = 1;
    window.cubeTurn = () => {
      const face = (name: string) => document.querySelector<HTMLElement>(`.cube [data-face=${name}]`);
      const [from, to] = [face('from'), face('to')];
      if (!from || !to) return null;
      const [a, b] = [pose(from), pose(to)];
      if (a.turn) way = Math.sign(a.turn); // at rest the faces don't tell which way they came
      return a.shown ? a.turn : b.turn + way;
    };
  });

/**
 * A Switch has landed: the cube is gone, which it is once the viewer has the Book's Pages in. In CI's software WebGL that
 * takes seconds, so 20 (#251). Also true before a cube appears: check the address, the Title or the counter first, which
 * show the new Book while the cube still turns (#220).
 */
export const landed = (page: Page) => expect(page.locator('.cube')).toBeHidden({ timeout: 20_000 });

/** No Sheet is in flight: the still image is under the canvas again. */
export const liesStill = (page: Page) =>
  expect(
    page.locator('.book-still, .book-closed').filter({ visible: true }).first(),
    'the still image shows',
  ).toBeVisible({ timeout: 20_000 });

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
 * hides during a Switch, and waiting for it would hold a gesture until the cube is gone. Stamped from `t0` (s); Chrome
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
