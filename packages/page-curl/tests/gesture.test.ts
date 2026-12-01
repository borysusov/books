import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../src/core/config';
import { TurnController, type VerticalDrag } from '../src/core/gesture';

// A single-layout stage: the Page is 100 CSS px wide, its left edge at client x = 100.
const make = (onVertical?: (d: VerticalDrag) => void) => {
  const c = new TurnController(
    { ...DEFAULTS },
    { layout: 'single', pageH: 1.5, nSheets: 3, project: (cx, cy) => ({ x: (cx - 100) / 100, y: (cy - 100) / 100 }) },
    onVertical,
  );
  c.reset(3);
  return c;
};

/** Drag from (x0, y0) by (dx, dy) in 10 steps, 10 ms apart, then release. */
const drag = (c: TurnController, x0: number, y0: number, dx: number, dy: number) => {
  c.down(1, x0, y0, 0);
  for (let i = 1; i <= 10; i++) {
    c.move(1, x0 + (dx * i) / 10, y0 + (dy * i) / 10, i * 10);
    c.tick(1 / 60);
  }
  c.up(1, x0 + dx, y0 + dy, 110);
};

const settle = (c: TurnController) => {
  for (let i = 0; i < 600 && c.turns.length; i++) c.tick(1 / 60);
};

describe('TurnController gestures', () => {
  it('a horizontal drag Turns the Page (unchanged)', () => {
    const events: VerticalDrag[] = [];
    const c = make((d) => events.push(d));
    drag(c, 190, 150, -80, 5);
    settle(c);
    expect(c.index).toBe(1);
    expect(events).toEqual([]);
  });

  it('a release decides from where the pointer is, not from the last drawn frame (slow frames)', () => {
    const c = make();
    c.down(1, 190, 150, 0);
    c.tick(1 / 60); // one frame at the press, then none until the release
    for (let i = 1; i <= 10; i++) c.move(1, 190 - 8 * i, 150, i * 10);
    c.move(1, 110, 150, 500); // held still, so no flick
    c.up(1, 110, 150, 510);
    settle(c);
    expect(c.index).toBe(1);
  });

  it('a vertical drag is reported with progress and release velocity, and Turns nothing', () => {
    const events: VerticalDrag[] = [];
    const c = make((d) => events.push(d));
    drag(c, 160, 150, 3, 100);
    settle(c);
    expect(c.index).toBe(0);
    expect(c.turns).toEqual([]);
    const moves = events.filter((e) => e.phase === 'move');
    expect(moves.length).toBeGreaterThan(5);
    expect(moves.map((e) => e.dy)).toEqual([...moves.map((e) => e.dy)].sort((a, b) => a - b));
    const end = events.at(-1)!;
    expect(end.phase).toBe('release');
    expect(end.dy).toBe(100);
    expect(end.vy).toBeGreaterThan(500); // px/s
  });

  it('without the option a vertical drag does nothing', () => {
    const c = make();
    drag(c, 160, 150, 3, 100);
    settle(c);
    expect(c.index).toBe(0);
    expect(c.pointer).toBeNull();
  });

  it('the axis stays locked: a vertical start then a horizontal sweep never Turns', () => {
    const events: VerticalDrag[] = [];
    const c = make((d) => events.push(d));
    c.down(1, 190, 150, 0);
    c.move(1, 190, 170, 10); // locks vertical
    c.move(1, 110, 175, 20); // now mostly horizontal
    c.tick(1 / 60);
    c.up(1, 100, 175, 30);
    settle(c);
    expect(c.index).toBe(0);
    expect(events.at(-1)).toMatchObject({ phase: 'release', dy: 25 });
  });

  it('the axis stays locked: a horizontal start then a vertical sweep still Turns', () => {
    const events: VerticalDrag[] = [];
    const c = make((d) => events.push(d));
    c.down(1, 190, 150, 0);
    c.move(1, 170, 152, 10); // locks horizontal
    c.move(1, 110, 260, 60);
    c.tick(1 / 60);
    c.up(1, 110, 260, 400);
    settle(c);
    expect(c.index).toBe(1);
    expect(events).toEqual([]);
  });

  it('a pointer cancel during a vertical drag is reported', () => {
    const events: VerticalDrag[] = [];
    const c = make((d) => events.push(d));
    c.down(1, 160, 150, 0);
    c.move(1, 160, 180, 10);
    c.cancel(1);
    expect(events.at(-1)?.phase).toBe('cancel');
    expect(c.pointer).toBeNull();
  });

  it('no Turn starts within 20 px of the left screen edge', () => {
    const c = make();
    c.reset(3, 1); // one Page turned, so a back Turn would be possible
    drag(c, 10, 150, 150, 0);
    settle(c);
    expect(c.index).toBe(1);
    drag(c, 30, 150, 150, 0);
    settle(c);
    expect(c.index).toBe(0);
  });
});

describe('TurnController index counts committed Turns', () => {
  it('a click counts at once, before the Sheet lands; quick clicks count one each', () => {
    const c = make();
    c.next();
    expect(c.index).toBe(1);
    c.tick(1 / 60);
    c.next();
    expect(c.index).toBe(2);
    c.next();
    expect(c.index).toBe(3);
    expect(c.turns.length).toBe(3); // all still in flight
    c.prev();
    expect(c.index).toBe(2);
    settle(c);
    expect(c.index).toBe(2);
  });

  it('a held Sheet counts on its starting side; a completed drag counts at release', () => {
    const c = make();
    c.down(1, 190, 150, 0);
    for (let i = 1; i <= 10; i++) {
      c.move(1, 190 - 8 * i, 150, i * 10);
      c.tick(1 / 60);
      expect(c.index).toBe(0);
    }
    c.move(1, 110, 150, 500); // held still, so no flick
    c.up(1, 110, 150, 510);
    expect(c.index).toBe(1);
    expect(c.turns.length).toBe(1); // not landed yet
  });

  it('a drag that springs back never changes the count', () => {
    const c = make();
    c.reset(3, 1);
    c.down(1, 190, 150, 0);
    for (let i = 1; i <= 3; i++) {
      c.move(1, 190 - 8 * i, 150, i * 10);
      c.tick(1 / 60);
    }
    c.move(1, 166, 150, 500);
    c.up(1, 166, 150, 510);
    expect(c.turns.length).toBe(1);
    for (let i = 0; i < 600 && c.turns.length; i++) {
      expect(c.index).toBe(1);
      c.tick(1 / 60);
    }
    expect(c.index).toBe(1);
  });
});

describe('TurnController wheel', () => {
  it('one horizontal swipe Turns one Page; momentum is ignored until the wheel goes idle', () => {
    const c = make();
    let t = 0;
    // a swipe and its momentum tail: 30 events, 16 ms apart
    for (let i = 0; i < 30; i++) c.wheel(20, 2, (t += 16));
    settle(c);
    expect(c.index).toBe(1);
    // after an idle gap the next swipe Turns again
    t += 500;
    for (let i = 0; i < 30; i++) c.wheel(20, 0, (t += 16));
    settle(c);
    expect(c.index).toBe(2);
    t += 500;
    for (let i = 0; i < 30; i++) c.wheel(-20, 0, (t += 16));
    settle(c);
    expect(c.index).toBe(1);
  });

  it('small or vertical wheel movement does not Turn', () => {
    const c = make();
    expect(c.wheel(10, 0, 0)).toBe(true);
    expect(c.wheel(0, 50, 20)).toBe(false);
    expect(c.wheel(5, 80, 40)).toBe(false);
    settle(c);
    expect(c.index).toBe(0);
  });
});
