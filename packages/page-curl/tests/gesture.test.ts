import { describe, expect, it } from 'vitest';
import { DEFAULTS, ONE_PAGE } from '../src/core/config';
import { TurnController, type VerticalDrag } from '../src/core/gesture';
import { bookPlaces, zoomAt } from '../src/core/frame';
import { boardAngle, deformPoint } from '../src/core/math';

// A single-layout stage: the Page is 100 CSS px wide, its left edge at client x = 100.
const make = (onVertical?: (d: VerticalDrag) => void) => {
  const c = new TurnController(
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

  it('a slow drag back right after a Turn has the Page under the finger, though the Turn is not quite at rest (#471)', () => {
    const c = make();
    c.next();
    for (let i = 0; i < 25; i++) c.tick(1 / 60); // off the screen, still coming to rest
    expect(c.turns).toHaveLength(1);
    c.down(1, 110, 75, 0);
    for (let i = 1; i <= 50; i++) {
      c.move(1, 110 + 1.4 * i, 75, i * 20);
      c.tick(1 / 60);
    }
    c.move(1, 180, 75, 1500); // held still, so no flick
    c.up(1, 180, 75, 1510);
    settle(c);
    expect(c.index).toBe(0);
  });

  it('Sheets before the first one never Turn: a phone shows no Cover (#471)', () => {
    const c = make();
    c.stage.first = 1;
    c.reset(3, 1);
    c.prev();
    drag(c, 120, 75, 70, 0);
    expect([c.index, c.turns.length]).toEqual([1, 0]);
  });

  it('a quick swipe Turns the Page also where slow frames let few of its moves through', () => {
    const c = make();
    c.down(1, 190, 150, 0);
    for (const [x, t] of [
      [180, 3],
      [165, 71],
      [150, 132],
    ] as const)
      c.move(1, x, 150, t);
    c.up(1, 150, 150, 174); // 25 px in the last 100 ms, but the only moves in them are at the same place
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

  it('a Page caught as it Turns goes on when the press becomes a vertical drag (#474)', () => {
    const c = make(() => {});
    c.next();
    for (let i = 0; i < 5; i++) c.tick(1 / 60);
    expect(c.turns[0]!.target).toBe('turned');
    drag(c, 130, 150, 3, 100);
    settle(c);
    expect(c.index).toBe(1);
  });

  it.each([
    ['forward', 'next', 1, 1],
    ['back', 'prev', 1, 0],
  ] as const)(
    'so does one Turning %s where a vertical drag means nothing: a phone has no Switch (#471)',
    (_, step, from, to) => {
      for (const x of [130, 170]) {
        const c = make();
        c.reset(3, step === 'next' ? 0 : from);
        c[step]();
        for (let i = 0; i < 5; i++) c.tick(1 / 60);
        drag(c, x, 150, 3, 100);
        settle(c);
        expect(c.index, `pressed at ${x}`).toBe(to);
      }
    },
  );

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

/** A click: press and release 50 ms later, one frame between. */
const click = (c: TurnController, x: number, y: number, t = 0) => {
  c.down(1, x, y, t);
  c.tick(1 / 60);
  c.up(1, x, y, t + 50);
};

describe('TurnController clicks (#155)', () => {
  it('a click anywhere on the right half Turns forward, on the left half back (not only in the edge zones)', () => {
    const c = make();
    click(c, 160, 150);
    expect(c.index).toBe(1);
    settle(c);
    click(c, 140, 150);
    expect(c.index).toBe(0);
  });

  it('a click outside the Page never Turns', () => {
    const c = make();
    c.reset(3, 1);
    for (const [x, y] of [
      [210, 150], // right of the Page
      [60, 150], // left of it
      [195, 90], // above the outer edge
      [105, 260], // below the inner edge
    ] as const) {
      click(c, x, y);
      settle(c);
      expect(c.index).toBe(1);
    }
  });

  it('five quick clicks Turn five Sheets in order', () => {
    const c = make();
    c.reset(6);
    for (let i = 0; i < 5; i++) {
      click(c, 160, 150, i * 100);
      for (let k = 0; k < 3; k++) c.tick(1 / 60);
    }
    expect(c.index).toBe(5);
    settle(c);
    expect(c.turned).toEqual([true, true, true, true, true, false]);
  });

  it('a click during a Turn does not stop that Turn', () => {
    const c = make();
    c.reset(3, 1);
    c.next();
    for (let k = 0; k < 6; k++) c.tick(1 / 60);
    const x = c.turns[0]!.s.x.x;
    click(c, 140, 150); // left half: grabs the Sheet in flight, then Turns it back
    expect(c.index).toBe(1);
    c.tick(1 / 60);
    expect(c.turns[0]!.target).toBe('flat');
    expect(c.turns[0]!.s.x.x).not.toBe(x);
  });

  it('a Sheet past the spine is drawn over the Sheet turned before it, even while that one is still landing', () => {
    const c = make();
    c.next();
    for (let k = 0; k < 20; k++) c.tick(1 / 60); // nearly down on the left, still in flight
    c.next();
    expect(c.drawOrder().map((t) => t.sheet)).toEqual([1, 0]); // the new one still on the right: under
    for (let k = 0; k < 8; k++) c.tick(1 / 60);
    expect(c.turns.length).toBe(2);
    expect(c.drawOrder().map((t) => t.sheet)).toEqual([0, 1]); // past the spine: over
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
    for (let i = 0; i < 30; i++) c.wheel(20, (t += 16));
    settle(c);
    expect(c.index).toBe(1);
    // after an idle gap the next swipe Turns again
    t += 500;
    for (let i = 0; i < 30; i++) c.wheel(20, (t += 16));
    settle(c);
    expect(c.index).toBe(2);
    t += 500;
    for (let i = 0; i < 30; i++) c.wheel(-20, (t += 16));
    settle(c);
    expect(c.index).toBe(1);
  });

  it("a second swipe during the first one's momentum Turns again, with no idle gap (#155)", () => {
    const c = make();
    let t = 0;
    const swipe = [2, 6, 14, 24, 30, 30, 24];
    const momentum = [20, 16, 13, 13, 14, 10, 8, 6, 5, 4, 3, 3, 2];
    for (const d of [...swipe, ...momentum, ...swipe, ...momentum]) c.wheel(d, (t += 16));
    settle(c);
    expect(c.index).toBe(2);
  });

  it('a long, jittery momentum tail Turns only once', () => {
    const c = make();
    let t = 0;
    const tail = Array.from({ length: 150 }, (_, i) => Math.max(0, Math.round(30 * Math.exp(-i / 25)) + ((i % 3) - 1)));
    for (const d of [2, 6, 14, 24, 30, ...tail]) c.wheel(d, (t += 16));
    settle(c);
    expect(c.index).toBe(1);
  });

  it('a swipe back during momentum Turns back at once', () => {
    const c = make();
    let t = 0;
    for (const d of [10, 20, 30, 20, 10, -5, -20, -30]) c.wheel(d, (t += 16));
    settle(c);
    expect(c.index).toBe(0);
    expect(c.turned).toEqual([false, false, false]);
  });

  it('a small wheel movement does not Turn', () => {
    const c = make();
    c.wheel(10, 0);
    settle(c);
    expect(c.index).toBe(0);
  });
});

describe('TurnController drag catch-up (#69)', () => {
  // A Spread stage: the Spread is 200 CSS px wide, the spine at client x = 200.
  const spread = () => {
    const c = new TurnController({
      layout: 'spread',
      pageH: 1.5,
      nSheets: 3,
      project: (cx, cy) => ({ x: (cx - 200) / 100, y: (cy - 100) / 100 }),
    });
    c.reset(3, 1);
    return c;
  };
  const frames = Math.round(DEFAULTS.catchUp * 60);
  /** Press at x0, move to x1 (past the threshold), then hold still for n frames; returns P.x per frame. */
  const hold = (c: TurnController, x0: number, x1: number, n = frames) => {
    c.down(1, x0, 150, 0);
    c.move(1, x1, 150, 10);
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      c.tick(1 / 60);
      xs.push(c.turns[0]!.s.x.x);
    }
    return xs;
  };
  const decreasing = (xs: number[]) => xs.every((x, i) => i === 0 || x <= xs[i - 1]!);

  it('a middle-of-Page drag starts with the edge at the outer side and reaches the pointer in catchUp, no overshoot', () => {
    const c = make();
    const xs = hold(c, 160, 150); // grabbed at 0.6, finger now at 0.5
    expect(c.turns[0]!.g.x).toBe(1);
    expect(xs[0]).toBeGreaterThan(0.85);
    expect(decreasing(xs)).toBe(true);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0.5);
    expect(xs.at(-1)).toBeCloseTo(0.5, 6);
    c.move(1, 140, 150, 400);
    c.tick(1 / 60);
    expect(c.turns[0]!.s.x.x).toBeCloseTo(0.4, 6); // then it follows exactly
  });

  it('while catching up the target is the current pointer', () => {
    const still = make();
    const moved = make();
    hold(still, 160, 150, 3);
    hold(moved, 160, 150, 3);
    moved.move(1, 130, 150, 60);
    still.tick(1 / 60);
    moved.tick(1 / 60);
    expect(moved.turns[0]!.s.x.x - still.turns[0]!.s.x.x).toBeCloseTo(-0.2, 6);
  });

  it('an edge-zone drag follows the pointer from the first move (unchanged)', () => {
    const c = make();
    const xs = hold(c, 190, 180, 1);
    expect(c.turns[0]!.g.x).toBeCloseTo(0.9, 6);
    expect(xs[0]).toBeCloseTo(0.8, 6);
  });

  it('a release during the catch-up uses the usual rule: the pose and the flick decide', () => {
    // slow release one frame in: the pose is still near the outer edge, so it settles back
    let c = make();
    hold(c, 160, 150, 0);
    c.move(1, 110, 150, 400);
    c.tick(1 / 60);
    c.up(1, 110, 150, 500);
    settle(c);
    expect(c.index).toBe(0);
    // slow release once the edge has reached the finger past the middle: it Turns
    c = make();
    hold(c, 160, 150, 0);
    c.move(1, 110, 150, 400);
    for (let i = 0; i < frames; i++) c.tick(1 / 60);
    c.up(1, 110, 150, 500);
    settle(c);
    expect(c.index).toBe(1);
    // a flick one frame in Turns
    c = make();
    hold(c, 160, 150, 1);
    c.move(1, 130, 150, 30);
    c.up(1, 120, 150, 40);
    settle(c);
    expect(c.index).toBe(1);
  });

  it('Spread: a forward drag from the middle of the right Page catches up the same way', () => {
    const c = spread();
    const xs = hold(c, 260, 250); // grabbed at 0.6
    expect(c.turns[0]!.g.x).toBe(1);
    expect(xs[0]).toBeGreaterThan(0.85);
    expect(decreasing(xs)).toBe(true);
    expect(xs.at(-1)).toBeCloseTo(0.5, 6);
  });

  it('Spread: a back drag from the middle of the left Page brings its outer edge to the finger', () => {
    const c = spread();
    const xs = hold(c, 140, 150); // grabbed at −0.6, finger now at −0.5
    const t = c.turns[0]!;
    expect(t.dir).toBe(-1);
    expect(xs[0]).toBeLessThan(-0.85);
    expect(decreasing(xs.map((x) => -x))).toBe(true);
    expect(Math.max(...xs)).toBeLessThanOrEqual(-0.5);
    expect(xs.at(-1)).toBeCloseTo(-0.5, 6);
  });

  it('Spread: once caught up, the edge follows the finger exactly up and down too (#159 left it so)', () => {
    const c = spread();
    hold(c, 260, 250); // grabbed at 0.6, finger now at 0.5
    c.move(1, 240, 120, 400); // up 0.3 and further across
    c.tick(1 / 60);
    expect(c.turns[0]!.s.x.x).toBeCloseTo(0.4, 6);
    expect(c.turns[0]!.s.x.y).toBeCloseTo(0.2, 6);
  });

  it('Single page: a back drag from the middle brings the curl edge to the finger', () => {
    const c = make();
    c.reset(3, 1);
    const edge = () => {
      const a = c.turns[0]!.axis!;
      return a.p0.x + a.r * a.n.x;
    };
    hold(c, 140, 150, 1); // grabbed at 0.4, finger now at 0.5
    expect(edge()).toBeLessThan(0.2);
    for (let i = 1; i < frames; i++) c.tick(1 / 60);
    expect(edge()).toBeCloseTo(0.5, 2);
  });
});

describe('TurnController smooth drags (#159)', () => {
  const corners = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1.5 },
    { x: 1, y: 1.5 },
  ];
  /** Where each corner of the held Sheet is drawn, flat when there is no curl. */
  const pose = (c: TurnController) => {
    const a = c.turns[0]?.axis;
    return corners.map((v) => (a ? deformPoint(v, a) : { ...v, z: 0 }));
  };
  /** The largest distance any corner moves between two poses, in CSS px (the Page is 100 px wide). */
  const jump = (a: ReturnType<typeof pose>, b: ReturnType<typeof pose>) =>
    Math.max(...a.map((p, i) => 100 * Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y, p.z - b[i]!.z)));

  it('an edge grab moved up and down bends smoothly: no drop to flat, no flapping', () => {
    const c = make();
    c.down(1, 199, 175, 0);
    for (let i = 1; i <= 5; i++) c.move(1, 199 - 2 * i, 175, i * 10); // locks horizontal, finger 10 px in
    c.tick(1 / 60);
    let last = pose(c);
    let at = { x: 189, y: 175 };
    let worst = 0;
    // 1 px steps up 30, down 60, up 30, while the finger wobbles 9–11 px in from where it grabbed
    const ys = [...Array(30).keys()].map((i) => i + 1);
    const path = [...ys, ...ys.map((i) => 30 - 2 * i), ...ys.map((i) => i - 30)];
    path.forEach((dy, i) => {
      const to = { x: 189 + (i % 3) - 1, y: 175 + dy };
      c.move(1, to.x, to.y, 60 + i * 16);
      c.tick(1 / 60);
      expect(c.turns[0]!.axis).not.toBeNull();
      const now = pose(c);
      worst = Math.max(worst, jump(last, now) / Math.hypot(to.x - at.x, to.y - at.y));
      last = now;
      at = to;
    });
    expect(worst).toBeLessThan(8); // px a corner moves per px of finger (it was 18, with drops to flat)
  });

  /** Throw the held Sheet from (x0, y0) by (dx, dy) in 80 ms; returns, per frame until it lands, how far it is from flat. */
  const throwBack = (c: TurnController, x0: number, y0: number, dx: number, dy: number) => {
    c.down(1, x0, y0, 0);
    for (let i = 1; i <= 10; i++) {
      c.move(1, x0 + (dx * i) / 10, y0 + (dy * i) / 10, i * 8);
      c.tick(0.008);
    }
    c.up(1, x0 + dx, y0 + dy, 80);
    expect(c.turns[0]!.target).toBe('flat');
    const flat = corners.map((v) => ({ ...v, z: 0 }));
    const off: number[] = [];
    while (c.turns.length && off.length < 300) {
      off.push(jump(pose(c), flat));
      c.tick(1 / 60);
    }
    return off;
  };

  it('a Sheet thrown back to flat unrolls to the end: never stuck with a curled corner, never a snap', () => {
    const cases = [
      () => {
        const c = make();
        c.reset(3, 1);
        return throwBack(c, 110, 110, 50, 40);
      }, // single, curl mode, diagonal
      () => {
        const c = make();
        c.reset(3, 1);
        return throwBack(c, 130, 230, 60, -40);
      },
    ];
    for (const run of cases) {
      const off = run();
      expect(off.length).toBeGreaterThan(5);
      for (let i = 1; i < off.length; i++) expect(off[i]!).toBeLessThanOrEqual(off[i - 1]! + 1e-6);
      expect(off.at(-1)!).toBeLessThan(0.5); // px: the last drawn frame before it lies flat
    }
  });

  it('Spread: the left Page thrown diagonally back lands without a curled corner', () => {
    const c = new TurnController({
      layout: 'spread',
      pageH: 1.5,
      nSheets: 3,
      project: (cx, cy) => ({ x: (cx - 200) / 100, y: (cy - 100) / 100 }),
    });
    c.reset(3, 1);
    const off = throwBack(c, 110, 120, 60, 50);
    for (let i = 1; i < off.length; i++) expect(off[i]!).toBeLessThanOrEqual(off[i - 1]! + 1e-6);
    expect(off.at(-1)!).toBeLessThan(0.5);
  });
});

describe('TurnController: the Cover lands flat with its Board (#186)', () => {
  // The Cover's Sheet is the front Board: 3 % wider than the Page on the three outer sides (viewer coverGeo).
  const B = 0.03;
  const H = 1.5;
  const make = () => {
    const c = new TurnController({
      layout: 'single',
      pageH: H,
      board: B,
      nSheets: 3,
      project: (cx, cy) => ({ x: (cx - 100) / 100, y: (cy - 100) / 100 }),
    });
    c.reset(3);
    return c;
  };
  const corners = [
    { x: 0, y: -B },
    { x: 1 + B, y: -B },
    { x: 0, y: H + B },
    { x: 1 + B, y: H + B },
  ];
  /** Per frame until the Cover lands, how far its Board's farthest corner is from flat, in CSS px (Page 100 px wide). */
  const landing = (c: TurnController) => {
    const off: number[] = [];
    while (c.turns.length && off.length < 300) {
      const a = c.turns[0]!.axis;
      off.push(
        Math.max(
          ...corners
            .map((v) => (a ? deformPoint(v, a) : { ...v, z: 0 }))
            .map((p, i) => 100 * Math.hypot(p.x - corners[i]!.x, p.y - corners[i]!.y, p.z)),
        ),
      );
      c.tick(1 / 60);
    }
    return off;
  };
  const expectClean = (off: number[]) => {
    expect(off.length).toBeGreaterThan(5);
    // nothing of the Board stays folded while the rest lies flat: it comes down with the spring, to a fraction of a px
    const last = off.slice(-10);
    expect(last).toEqual([...last].sort((a, b) => b - a));
    expect(last[0]).toBeLessThan(1);
    expect(last.at(-1)).toBeLessThan(0.05); // the hand-over to the still Page changes nothing one sees
  };

  it('‹ on the Cover: its Board strip unrolls with it, not folded until the last frame', () => {
    const c = make();
    c.reset(3, 1);
    c.prev();
    expectClean(landing(c));
  });

  it.each([
    ['a corner bent at an angle (edge grab)', 199, 249, 3],
    ['grabbed inside the Page (drag catch-up, #69)', 175, 175, 1.5],
  ])('the Cover let go after %s: the Board lands with the rest', (_, x, y, k) => {
    const c = make();
    c.down(1, x, y, 0);
    for (let i = 1; i <= 10; i++) {
      c.move(1, x - k * i, y - (2 * k * i) / 3, i * 10);
      c.tick(1 / 60);
    }
    for (let i = 0; i < 20; i++) c.tick(1 / 60); // held still: no flick
    c.up(1, x - 10 * k, y - (20 * k) / 3, 400);
    expect(c.turns[0]!.target).toBe('flat');
    expectClean(landing(c));
  });
});

describe('TurnController: the back Board closes the Book (#425)', () => {
  // three Sheets, the last one the back Board; one Page shown is 100 CSS px wide from client x = 100, a Spread's spine at 200
  const make = (layout: 'single' | 'spread', turned = 2) => {
    const spine = layout === 'single' ? 100 : 200;
    const c: TurnController = new TurnController({
      layout,
      pageH: 1.5,
      nSheets: 3,
      board: 0.03,
      back: true,
      backW: 1.05,
      // one Page shown, the Book moves over as it closes, so the Back cover lies where the Cover did
      project: (cx, cy, _, closed = c.closed()) => ({
        x: (cx - spine) / 100 - (layout === 'single' ? closed.back : 0),
        y: (cy - 100) / 100,
      }),
    });
    c.reset(3, turned);
    return c;
  };

  it.each(['single', 'spread'] as const)(
    'closes and opens by a step, a click, a drag and a swipe, and stops there: %s',
    (layout) => {
      const [right, left] = layout === 'single' ? [190, 110] : [290, 110];
      const go = {
        step: [(c: TurnController) => c.next(), (c: TurnController) => c.prev()],
        click: [right, left].map((x) => (c: TurnController) => {
          c.down(1, x, 150, 0);
          c.up(1, x, 150, 50);
        }),
        drag: [(c: TurnController) => drag(c, right, 150, -75, 0), (c: TurnController) => drag(c, left, 150, 75, 0)],
        swipe: [(c: TurnController) => c.wheel(60, 0), (c: TurnController) => c.wheel(-60, 0)],
      };
      for (const [name, [close, open]] of Object.entries(go)) {
        const c = make(layout);
        close!(c);
        settle(c);
        expect([c.index, c.closing], `${name}: closed`).toEqual([3, 1]);
        const again = make(layout, 3);
        close!(again);
        settle(again);
        expect(again.index, `${name}: a further step does nothing`).toBe(3);
        open!(again);
        settle(again);
        expect([again.index, again.closing], `${name}: open again`).toEqual([2, 0]);
      }
    },
  );

  it('Turns flat about the spine, by the same angle as the Cover at every moment', () => {
    const [cover, back] = [make('spread', 0), make('spread', 2)];
    cover.stage.coverW = cover.stage.backW;
    cover.next();
    back.next();
    let frames = 0;
    while (cover.turns.length && back.turns.length) {
      cover.tick(1 / 60);
      back.tick(1 / 60);
      const u = cover.turns[0] ? cover.turnedPart(cover.turns[0]) : 1;
      expect(boardAngle(back.closing)).toBeCloseTo(boardAngle(u), 9);
      frames++;
    }
    expect(frames).toBeGreaterThan(20);
    expect([cover.turns.length, back.turns.length]).toEqual([0, 0]);
  });

  it.each([
    ['closing', 2, 198, -1],
    ['opening', 3, 102, 1],
  ] as const)(
    "one Page shown, %s: the Board's outer edge stays under the finger while the Book moves over",
    (_, turned, from, dir) => {
      const c = make('single', turned);
      c.down(1, from, 175, 0);
      for (let i = 1; i <= 90; i++) {
        const x = from + dir * i;
        c.move(1, x, 175, i * 10);
        c.tick(1 / 60);
        // the Book moves over by its Page's width as the Board closes; seen from straight above
        const edge = 100 + 100 * (c.closing + Math.cos(boardAngle(c.closing)));
        expect(Math.abs(edge - x)).toBeLessThan(4.5);
      }
    },
  );

  it('one Page shown: let go before half way it falls back, past it it closes', () => {
    for (const [dx, index] of [
      [-40, 2],
      [-60, 3],
    ] as const) {
      const c = make('single');
      c.down(1, 195, 175, 0);
      for (let i = 1; i <= 10; i++) c.move(1, 195 + (dx * i) / 10, 175, i * 10);
      c.move(1, 195 + dx, 175, 500); // held still: no flick
      c.up(1, 195 + dx, 175, 510);
      settle(c);
      expect(c.index).toBe(index);
    }
  });
});

describe('TurnController: a closed Book changes its size and place as its Board Turns (#426)', () => {
  // seen from straight above, zoomed as the viewer zooms its camera; with `eye`, from 2.26 screen heights over the spine
  const screens = {
    desktop: [1280, 800, true, { x: 4, y: 121 }, { w: 1228, h: 629 }],
    phone: [390, 844, false, { x: 4, y: 44 }, { w: 382, h: 756 }],
  } as const;
  const make = (screen: keyof typeof screens, turned: number, aspect = 0.8, reducedMotion = false, eye = false) => {
    const [w, h, spread, from, size] = screens[screen];
    const box = { ...size, room: { x: -from.x, y: -from.y, w, h } };
    const places = bookPlaces({ aspect, coverAspect: aspect, backAspect: aspect }, box, spread);
    const { fit, front, back } = places;
    const spine = front.flat.x;
    const c: TurnController = new TurnController({
      layout: spread ? 'spread' : 'single',
      reducedMotion,
      pageH: fit.h / fit.pageW,
      nSheets: 4,
      board: fit.board / fit.pageW,
      back: true,
      coverW: front.flat.w / fit.pageW,
      backW: back.flat.w / fit.pageW,
      project: (cx, cy, height, closed = c.closed()) => {
        const z = zoomAt(places, closed);
        const nearer = eye ? 1 - (height * fit.pageW * z.sx) / (2.26 * h) : 1;
        return {
          x: (((cx - from.x - z.x) / z.sx - spine) / fit.pageW) * nearer,
          y: (fit.y + fit.h - (cy - from.y - z.y) / z.sy) / fit.pageW,
        };
      },
    });
    c.reset(4, turned);
    /** Where a point of the Board in flight, `part` of its width from the spine, is on the screen. */
    const seen = (width: number) => {
      const t = c.turns[0]!;
      const z = zoomAt(places, c.closed());
      return from.x + z.x + z.sx * (spine + fit.pageW * width * Math.cos(boardAngle(c.turnedPart(t))));
    };
    return { c, seen, places };
  };
  const total = (closed: { front: number; back: number }) => closed.front + closed.back;

  it.each([
    ['desktop, the Cover', 'desktop', 0, 900, -1, 0.8],
    ['desktop, the Back cover opening', 'desktop', 4, 380, 1, 0.8],
    ['desktop, the Back cover closing', 'desktop', 3, 1090, -1, 0.8],
    ['desktop, a landscape Book closing', 'desktop', 3, 1200, -1, 1.28],
    ['phone, the Cover', 'phone', 0, 380, -1, 0.8],
    ['phone, the landscape Cover', 'phone', 0, 380, -1, 1.28],
  ] as const)(
    '%s: the point grabbed stays under the finger, and size and place follow it',
    (_, screen, turned, x, dir, aspect) => {
      const { c, seen } = make(screen, turned, aspect);
      c.down(1, x, 420, 0);
      c.tick(1 / 60);
      expect(c.closed()).toEqual({ front: Number(turned === 0), back: Number(turned === 4) }); // the press moves nothing
      let last = total(c.closed());
      const opening = turned !== 3;
      for (let i = 1; i <= 300; i += 3) {
        c.move(1, x + dir * i, 420, i * 5);
        c.tick(1 / 60);
        const now = total(c.closed());
        expect(opening ? last - now : now - last).toBeGreaterThanOrEqual(-1e-6);
        last = now;
        if (i > 60) expect(Math.abs(seen(c.turns[0]!.g.x) - (x + dir * i))).toBeLessThan(1); // caught up (#69)
      }
      expect(last).toBeGreaterThan(0);
      expect(last).toBeLessThan(1);
    },
  );

  it.each([
    ['phone', 3, 370, 230],
    ['phone', 0, 380, 300],
    ['phone', 4, 60, 140],
    ['desktop', 3, 1090, 800],
    ['desktop', 0, 900, 750],
    ['desktop', 4, 380, 530],
  ] as const)(
    'a press anywhere catches a Board that falls back, and a drag from it moves that Board only: %s, %i turned (#456)',
    (screen, turned, from, to) => {
      const width = screens[screen][0];
      for (const at of [0.1, 0.3, 0.5, 0.7, 0.9]) {
        const { c } = make(screen, turned);
        c.down(1, from, 420, 0);
        for (let i = 1; i <= 10; i++) c.move(1, from + ((to - from) * i) / 10, 420, i * 10);
        c.tick(1 / 60);
        c.move(1, to, 420, 500); // held still: no flick
        c.up(1, to, 420, 510);
        for (let i = 0; i < 3; i++) c.tick(1 / 60);
        expect(c.turns[0]!.target, 'on its way back').not.toBeNull();
        const before = total(c.closed());
        c.down(2, width * at, 420, 600);
        for (let i = 0; i < 10; i++) c.tick(1 / 60);
        expect(total(c.closed()), `pressed at ${at}`).toBeCloseTo(before, 6);
        for (let i = 1; i <= 10; i++) {
          c.move(2, width * at + 5 * i, 420, 600 + i * 10);
          c.tick(1 / 60);
        }
        expect(c.turns.map((t) => t.sheet)).toEqual([Math.min(turned, 3)]); // the back Board is the last of the four
        // it follows the finger, to the right: the Cover closes, the back Board opens
        expect((total(c.closed()) - before) * (turned === 0 ? 1 : -1), `follows from ${at}`).toBeGreaterThan(0.01);
        c.up(2, width * at + 50, 420, 1200);
        settle(c);
        expect(c.index).toBe(turned);
      }
    },
  );

  it.each([
    ['opens', 0, 'next', 1],
    ['closes on its Back cover', 3, 'next', 4],
    ['opens from its Back cover', 4, 'prev', 3],
    ['closes on its Cover', 1, 'prev', 0],
  ] as const)('a Book that %s does so also when a vertical drag catches its Board (#474)', (_, turned, step, to) => {
    for (const at of [0.1, 0.5, 0.9]) {
      const { c } = make('desktop', turned);
      c.onVertical = () => {};
      c[step]();
      for (let i = 0; i < 5; i++) c.tick(1 / 60);
      drag(c, screens.desktop[0] * at, 420, 40, -200);
      settle(c);
      expect(c.index, `pressed at ${at}`).toBe(to);
    }
  });

  it.each([
    ['the Cover', 0, 900, 750],
    ['the End card, closing', 3, 1090, 900],
    ['the Back cover', 4, 380, 500],
  ] as const)(
    'desktop, seen through a camera: a press at any moment of the way back holds the Board where it is, and a drag from it goes on evenly: %s (#456)',
    (_, turned, from, to) => {
      for (const at of [0.2, 0.5, 0.8])
        for (let frames = 1; frames < 40; frames++) {
          const { c } = make('desktop', turned, 0.8, false, true);
          const angle = () => boardAngle(c.turnedPart(c.turns[0]!));
          c.down(1, from, 150, 0);
          for (let i = 1; i <= 10; i++) c.move(1, from + ((to - from) * i) / 10, 150, i * 10);
          c.tick(1 / 60);
          c.move(1, to, 150, 500); // held still: no flick
          c.up(1, to, 150, 510);
          for (let i = 0; i < frames; i++) c.tick(1 / 60);
          if (!c.turns.length) break;
          const before = angle();
          const x = 1280 * at;
          c.down(2, x, 150, 600);
          for (let i = 0; i < 5; i++) c.tick(1 / 60);
          expect(Math.abs(angle() - before), `pressed at ${at}, frame ${frames}`).toBeLessThan(0.02);
          let last = angle();
          for (let i = 1; i <= 40; i++) {
            c.move(2, x + Math.sign(to - from) * 2 * i, 150, 600 + i * 10);
            c.tick(1 / 60);
            expect(Math.abs(angle() - last), `${2 * i} px on, frame ${frames}`).toBeLessThan(0.2);
            last = angle();
          }
        }
    },
  );

  it.each([
    ['the Back cover closing', 3, 370, -1],
    ['the Back cover opening', 4, 60, 1],
    ['the Cover closing', 1, 60, 1],
  ] as const)("phone, %s: a Page's width of the finger's way Turns it over, evenly", (_, turned, x, dir) => {
    for (const aspect of [0.8, 1.28]) {
      const { c } = make('phone', turned, aspect);
      const before = total(c.closed());
      c.down(1, x, 420, 0);
      let last = before;
      for (let i = 10; i <= 300; i += 10) {
        c.move(1, x + dir * i, 420, i * 5);
        c.tick(1 / 60);
        const step = Math.abs(total(c.closed()) - last);
        expect(step).toBeLessThan(0.04); // a jump would be one large step
        last = total(c.closed());
      }
      expect(Math.abs(last - before)).toBeGreaterThan(0.7);
    }
  });

  it.each([
    ['desktop, the Cover', 'desktop', 0, 900, -1],
    ['desktop, the Back cover', 'desktop', 4, 380, 1],
    ['phone, the Cover', 'phone', 0, 380, -1],
    ['phone, the Back cover', 'phone', 4, 60, 1],
  ] as const)('let go half way, all go back to where they began: %s', (_, screen, turned, x, dir) => {
    const { c } = make(screen, turned);
    const closed = c.closed();
    c.down(1, x, 420, 0);
    for (let i = 1; i <= 10; i++) {
      c.move(1, x + dir * 6 * i, 420, i * 20);
      c.tick(1 / 60);
    }
    c.move(1, x + dir * 60, 420, 900); // held still: no flick
    expect(total(c.closed()), 'it moves with the finger').toBeLessThan(1);
    c.up(1, x + dir * 60, 420, 910);
    settle(c);
    expect(c.closed()).toEqual(closed);
    expect(c.index).toBe(turned);
  });

  it.each([
    ['desktop', 0, 300],
    ['desktop', 3, 300],
    ['phone', 0, 40],
    ['phone', 1, 360],
  ] as const)(
    'a press in the middle of the motion holds it where it is, with no jump: %s, from %s',
    (screen, turned, x) => {
      for (let frames = 1; frames < 14; frames++) {
        const { c } = make(screen, turned);
        if (turned === 1) c.prev();
        else c.next();
        for (let i = 0; i < frames; i++) c.tick(1 / 60);
        const before = total(c.closed());
        c.down(1, x, 420, 1000);
        c.tick(1 / 60);
        expect(total(c.closed())).toBeCloseTo(before, 5);
        c.move(1, x + 9, 420, 1100); // past the threshold: the drag begins
        c.tick(1 / 60);
        expect(Math.abs(total(c.closed()) - before)).toBeLessThan(0.06);
      }
    },
  );

  it.each([
    ['desktop', 1090, 380],
    ['phone', 340, 39],
  ] as const)(
    '%s: the swipe that closes the Book opens it again, though the closed one is larger',
    (screen, from, back) => {
      const { c, places } = make(screen, 3);
      const swipe = (x: number, dir: number) => {
        const way = 0.45 * places.fit.pageW * dir; // over 1 s: a little more than a flick
        c.down(1, x, 420, 0);
        for (let i = 1; i <= 20; i++) c.move(1, x + (way * i) / 20, 420, i * 50);
        c.up(1, x + way, 420, 1000);
        for (let i = 0; i < 400; i++) c.tick(1 / 60);
      };
      swipe(from, -1);
      expect(c.index).toBe(4);
      swipe(back, 1);
      expect(c.index).toBe(3);
    },
  );

  it('a drag whose release never came goes on by where the Board is', () => {
    const { c } = make('desktop', 3);
    c.down(1, 1090, 420, 0);
    for (let i = 1; i <= 10; i++) c.move(1, 1090 - 5 * i, 420, i * 10);
    c.letGo();
    for (let i = 0; i < 400; i++) c.tick(1 / 60);
    expect(c.index).toBe(3);
    expect(c.turns).toEqual([]);
  });

  it('turned round in the middle, it runs back from there', () => {
    const { c } = make('desktop', 0);
    c.next();
    for (let i = 0; i < 6; i++) c.tick(1 / 60);
    const middle = c.closed().front;
    c.prev();
    c.tick(1 / 60);
    expect(Math.abs(c.closed().front - middle)).toBeLessThan(0.15);
    settle(c);
    expect(c.closed()).toEqual({ front: 1, back: 0 });
  });

  it('reduced motion: the size never follows, it changes at once with the Turn', () => {
    const { c } = make('desktop', 0, 0.8, true);
    c.down(1, 900, 420, 0);
    for (let i = 1; i <= 40; i++) {
      c.move(1, 900 - 15 * i, 420, i * 20);
      c.tick(1 / 60);
      expect(c.closed()).toEqual({ front: 1, back: 0 });
    }
    c.up(1, 300, 420, 900);
    expect(c.closed()).toEqual({ front: 0, back: 0 });
  });
});

describe('TurnController: a lifted corner is no Turn (#477, #478)', () => {
  // two Pages side by side, 100 px each, the spine at x = 200 and y going down from the Page's top at 100, as on a screen
  const spread = (nSheets = 4, turned = 2) => {
    const c = new TurnController({
      layout: 'spread',
      pageH: 1.5,
      nSheets,
      project: (cx, cy) => ({ x: (cx - 200) / 100, y: (250 - cy) / 100 }),
    });
    c.reset(nSheets, turned);
    return c;
  };
  const how = { dx: 0.26, dy: 0.16, up: 8, down: 8 };
  const corner = { dir: 1, top: false } as const;
  const run = (c: TurnController, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) c.tick(1 / 60);
  };
  const click = (c: TurnController, x: number, y: number) => {
    c.down(1, x, y, 0);
    c.tick(1 / 60);
    c.up(1, x, y, 50);
  };
  /** The corner that is up. */
  const up = (c: TurnController) => c.turns.filter((t) => t.peek?.left).map((t) => t.peek!.corner);

  it('rises to its pose and lies flat where it began; nothing counts as turned meanwhile', () => {
    const c = spread();
    expect(c.lift(corner, how, 0.95)).toBe(true);
    let highest = 0;
    while (c.turns.length) {
      highest = Math.max(highest, 1 - c.turns[0]!.s.x.x);
      expect([c.index, c.turning, c.lifted, c.animating]).toEqual([2, false, true, true]);
      c.tick(1 / 60);
    }
    expect(highest).toBeGreaterThan(0.25);
    expect(highest).toBeLessThanOrEqual(0.26);
    expect([c.index, c.lifted, c.animating]).toEqual([2, false, false]);
    expect(c.turned).toEqual([true, true, false, false]);
  });

  it('takes the Page over in the middle: next, prev, a click and a wheel Turn as from a flat Page', () => {
    const act: [(c: TurnController) => void, number][] = [
      [(c) => c.next(), 3],
      [(c) => c.prev(), 1],
      [(c) => click(c, 290, 200), 3],
      [(c) => click(c, 250, 200), 3],
      [(c) => click(c, 150, 200), 1],
      [(c) => void c.wheel(80, 0), 3],
    ];
    for (const [turn, index] of act) {
      const c = spread();
      c.lift(corner, how, 0.95);
      run(c, 0.4);
      turn(c);
      expect(c.index).toBe(index);
      settle(c);
      expect([c.index, c.turns.length]).toEqual([index, 0]);
    }
  });

  it('a drag from the lifted corner starts where the Page is, with no jump, and pulls it over', () => {
    const c = spread();
    c.lift(corner, how, 0.95);
    run(c, 0.4);
    const before = { ...c.turns[0]!.s.x };
    c.down(1, 295, 245, 0);
    c.tick(1 / 60);
    expect(Math.hypot(c.turns[0]!.s.x.x - before.x, c.turns[0]!.s.x.y - before.y)).toBeLessThan(1e-9);
    c.move(1, 285, 245, 20);
    c.tick(1 / 60);
    expect(c.turns[0]!.s.x.x).toBeCloseTo(before.x - 0.1);
    for (let i = 1; i <= 10; i++) c.move(1, 285 - 15 * i, 245, 20 + 10 * i);
    c.up(1, 135, 245, 130);
    settle(c);
    expect(c.index).toBe(3);
  });

  it('a drag from the middle of the Page brings the lifted corner to the finger, as a flat Page’s edge (#69)', () => {
    const c = spread();
    c.lift(corner, how, 0.95);
    run(c, 0.4);
    const before = c.turns[0]!.s.x.x;
    c.down(1, 250, 200, 0);
    c.move(1, 240, 200, 10);
    expect(c.turns[0]!.s.x.x).toBeCloseTo(before); // no jump
    run(c, 0.5);
    expect(c.turns[0]!.s.x.x).toBeCloseTo(0.4);
  });

  it('a drag from beside the Page moves the lifted corner by the finger’s way, with no jump', () => {
    const c = spread();
    c.lift(corner, how, 0.95);
    run(c, 0.4);
    const before = c.turns[0]!.s.x.x;
    c.down(1, 360, 200, 0);
    c.tick(1 / 60);
    expect(c.turns[0]!.s.x.x).toBeCloseTo(before);
    c.move(1, 340, 200, 20);
    c.tick(1 / 60);
    expect(c.turns[0]!.s.x.x).toBeCloseTo(before - 0.2);
  });

  it('a press that becomes a Switch lets the corner down', () => {
    const c = spread();
    c.onVertical = () => {};
    c.lift(corner, how, 0.95);
    run(c, 0.4);
    c.down(1, 290, 200, 0);
    c.move(1, 290, 240, 20);
    settle(c);
    expect([c.index, c.turns.length]).toEqual([2, 0]);
  });

  it('never lifts a Board, or any Page while the viewer says no', () => {
    const boards = spread(4, 1); // the Cover turned on the left
    boards.stage.coverW = 1.03;
    boards.stage.back = true;
    expect(boards.lift({ dir: -1, top: false }, how, 1)).toBe(false);
    boards.reset(4, 3); // the End card on the right
    expect(boards.lift(corner, how, 1)).toBe(false);
    const c = spread();
    c.mayLift = () => false;
    expect(c.lift(corner, how, 1)).toBe(false);
  });

  it('the mouse lifts the nearest of the four corners, holds it up at rest, and lets it down', () => {
    for (const [x, y, dir, top] of [
      [290, 230, 1, false],
      [290, 120, 1, true],
      [110, 230, -1, false],
      [110, 120, -1, true],
    ] as const) {
      const c = spread();
      c.hover({ cx: x, cy: y });
      run(c, 2);
      expect(up(c)).toEqual([{ dir, top }]);
      expect([c.animating, c.index]).toEqual([false, 2]); // no frames are drawn while it rests
      c.hover(null);
      expect(c.animating).toBe(true);
      run(c, 2);
      expect([c.turns.length, c.index]).toEqual([0, 2]);
    }
  });

  it('not in the middle of a Page, nor beside the Book', () => {
    const c = spread();
    for (const [cx, cy] of [
      [250, 200],
      [305, 200],
      [290, 260],
    ] as const) {
      c.hover({ cx, cy });
      expect(c.turns).toEqual([]);
    }
  });

  it('a mouse that goes back and forth quickly leaves the Page flat', () => {
    const c = spread();
    for (let i = 0; i < 40; i++) {
      c.hover(i % 2 ? { cx: 240, cy: 200 } : { cx: 292, cy: i % 4 ? 130 : 230 });
      c.tick(1 / 60);
      expect(c.turns.length).toBeLessThanOrEqual(1);
    }
    c.hover({ cx: 240, cy: 200 });
    run(c, 2);
    expect([c.turns.length, c.index]).toEqual([0, 2]);
  });

  it('a mouse that went on to another corner lifts that one once the first lies flat, with no further move', () => {
    const c = spread();
    c.hover({ cx: 290, cy: 230 });
    run(c, 0.5);
    c.hover({ cx: 290, cy: 120 });
    run(c, 2);
    expect(up(c)).toEqual([{ dir: 1, top: true }]);
  });

  it('a left Page lies on the left in every frame, also in the one its corner starts to lift in', () => {
    const c = spread();
    c.hover({ cx: 110, cy: 230 });
    const onLeft = () => c.turns.every((t) => c.turnedPart(t) > 0.5);
    expect([c.turns.length, onLeft()]).toEqual([1, true]);
    run(c, 0.5);
    c.hover({ cx: 110, cy: 120 });
    for (let i = 0; i < 120; i++) {
      c.tick(1 / 60);
      expect(onLeft()).toBe(true);
    }
    expect(up(c)).toEqual([{ dir: -1, top: true }]);
  });

  it('a mouse that came while the Page Turned lifts the next one’s corner once it has landed', () => {
    const c = spread();
    c.next();
    run(c, 0.1);
    c.hover({ cx: 290, cy: 230 });
    expect(c.lifted).toBe(false);
    settle(c);
    run(c, 1);
    expect(up(c)).toEqual([{ dir: 1, top: false }]);
  });

  it('after a click the next Page waits for the mouse to move', () => {
    const c = spread();
    c.hover({ cx: 290, cy: 230 });
    run(c, 0.5);
    click(c, 290, 230);
    settle(c);
    expect([c.index, c.lifted]).toEqual([3, false]);
    c.hover({ cx: 291, cy: 230 });
    expect(c.lifted).toBe(true);
  });

  it('tells of a pull: a drag that moves a Page, also one that falls back; not a click, a Switch or a drag the wrong way', () => {
    const pulls = (x: number, dx: number, dy: number) => {
      const c = spread();
      let n = 0;
      c.onPull = () => n++;
      c.onVertical = () => {};
      drag(c, x, 200, dx, dy);
      settle(c);
      return [n, c.index];
    };
    expect(pulls(290, -150, 0)).toEqual([1, 3]);
    expect(pulls(110, 150, 0)).toEqual([1, 1]);
    expect(pulls(290, -12, 0)[0]).toBe(1);
    expect(pulls(290, 0, 0)[0]).toBe(0);
    expect(pulls(290, 0, 60)[0]).toBe(0);
    expect(pulls(290, 30, 0)[0]).toBe(0);
  });
});

describe('One Page shown: a held Page follows the finger calmly, and its tip peels (#506)', () => {
  // a phone's Page, 390×844 CSS px, y going down, seen by the viewer's camera
  const [W, H] = [390, 844];
  const far = H / 2 / Math.tan((12.5 * Math.PI) / 180);
  const phone = () => {
    const project = (cx: number, cy: number, h: number) => {
      const k = 1 - (h * W) / far;
      return { x: 0.5 + ((cx - W / 2) * k) / W, y: (H / 2 + (H / 2 - cy) * k) / W };
    };
    const c = new TurnController({ layout: 'single', pageH: H / W, nSheets: 6, first: 1, project });
    c.reset(6, 2);
    return c;
  };
  /** Where the fold meets the Page's upper and lower end, CSS px; its tilt in degrees; the held point's image on the screen. */
  const fold = (c: TurnController) => {
    const { axis, g } = c.turns[0]!;
    const { p0, n } = axis!;
    const at = (y: number) => W * (p0.x - ((y - p0.y) * n.y) / n.x);
    const image = deformPoint(g, axis!);
    const k = 1 / (1 - (image.z * W) / far);
    const tip = { x: W / 2 + (image.x - 0.5) * W * k, y: H / 2 - (image.y * W - H / 2) * k };
    return { ends: [at(H / W), at(0)] as const, tilt: (Math.atan2(n.y, n.x) * 180) / Math.PI, tip };
  };
  /** A finger's shake, up to 3 px either way, the same in every run. */
  const shake = (i: number) =>
    (3 * (Math.sin(i * 0.9) + 0.7 * Math.sin(i * 0.37 + 1) + 0.5 * Math.sin(i * 1.7 + 2))) / 1.6;
  /** Pulls from (x, y) by (dx, dy) px a frame; `each` sees every frame with a fold, and where the finger is. */
  const pull = (
    c: TurnController,
    [x, y]: [number, number],
    [dx, dy]: [number, number],
    frames: number,
    shaky = false,
    each: (at: { x: number; y: number }) => void = () => {},
  ) => {
    c.down(1, x, y, 0);
    const at = { x, y };
    for (let i = 1; i <= frames; i++) {
      Object.assign(at, { x: x + dx * i, y: y + dy * i + (shaky ? shake(i) : 0) });
      c.move(1, at.x, at.y, i * 16);
      c.tick(1 / 60);
      if (c.turns[0]?.axis) each(at);
    }
    return at;
  };

  it.each([30, 110, 250, 420, 600, 740, 820])('a shaky finger never makes the fold jump, from %i px down', (y) => {
    // each end's way per frame, no further than the Page's edge, as past it there is no paper
    const ways = (shaky: boolean) => {
      const c = phone();
      const ends: number[][] = [];
      pull(c, [375, y], [-1.5, 0], 180, shaky, () => ends.push(fold(c).ends.map((x) => Math.min(x, W))));
      return ends.slice(1).map((now, i) => now.map((x, end) => x - ends[i]![end]!));
    };
    // only what the shake adds: a tip moves fast by itself while it comes to the finger
    const [shaky, steady] = [ways(true), ways(false)];
    expect(shaky).toHaveLength(steady.length);
    const added = shaky.flatMap((frame, i) => frame.map((way, end) => Math.abs(way - steady[i]![end]!)));
    expect(Math.max(...added)).toBeLessThan(12);
  });

  it('pulled straight across from the middle of the edge the fold stays upright, with the edge under the finger', () => {
    const c = phone();
    const at = pull(c, [385, 420], [-3, 0], 80);
    expect(Math.abs(fold(c).tilt)).toBeLessThan(0.1);
    expect(Math.abs(fold(c).tip.x - at.x)).toBeLessThan(2);
  });

  it('pulled up or down it tilts that way, never past the largest tilt or the spine', () => {
    for (const way of [1, -1]) {
      const c = phone();
      let most = 0;
      pull(c, [375, 420], [-3, 2.9 * way], 110, false, () => {
        const { tilt, ends } = fold(c);
        most = Math.max(most, tilt * way);
        expect(Math.min(...ends)).toBeGreaterThan(-1e-6);
      });
      expect(most).toBeGreaterThan(15);
      expect(most).toBeLessThanOrEqual(ONE_PAGE.maxTilt);
    }
  });

  it.each([
    ['upper', 110, 1],
    ['lower', 750, -1],
  ])('taken near the %s corner its tip peels and stays by the finger, also in a steep pull', (_, y, way) => {
    const c = phone();
    const at = pull(c, [360, y], [-1.4, 2 * way], 90);
    const { tilt, tip } = fold(c);
    expect(tilt * way).toBeGreaterThan(35);
    expect(Math.hypot(tip.x - at.x, tip.y - at.y)).toBeLessThan(44); // a finger's width
    c.up(1, at.x - 60, at.y, 1500);
    settle(c);
    expect(c.index).toBe(3);
  });

  it('a steep drag from the middle of the edge still Turns nothing, nor one at a corner where it means a Switch', () => {
    const c = phone();
    pull(c, [360, 420], [-1.4, 2], 90);
    settle(c);
    expect(c.index).toBe(2);
    const switches = phone();
    let heard = 0;
    switches.onVertical = () => heard++;
    pull(switches, [360, 110], [-1.4, 2], 20);
    expect(heard).toBeGreaterThan(0);
  });

  it('the corner the pull hint has lifted peels from where it is, with no jump', () => {
    const c = phone();
    c.lift({ dir: 1, top: false }, { dx: 0.2, dy: 0.2, up: 8, down: 8 }, 2);
    for (let i = 0; i < 40; i++) c.tick(1 / 60);
    const before = { ...c.turns[0]!.s.x };
    c.down(1, 340, 780, 0);
    c.tick(1 / 60);
    c.move(1, 330, 772, 16);
    c.tick(1 / 60);
    const { x, y } = c.turns[0]!.s.x;
    expect(Math.hypot(x - before.x, y - before.y) * W).toBeLessThan(20);
    for (let i = 1; i <= 60; i++) {
      c.move(1, 330 - 2 * i, 772 - 2 * i, 16 + 16 * i);
      c.tick(1 / 60);
    }
    expect(fold(c).tilt).toBeLessThan(-35);
  });

  it('a tilted Page caught as it falls back keeps its tilt and its place', () => {
    const c = phone();
    const at = pull(c, [375, 420], [-3, 3], 45);
    c.move(1, at.x, at.y, 2000); // held still, no flick
    c.up(1, at.x, at.y, 2300);
    expect(c.turns[0]!.target).toBe('flat');
    for (let i = 0; i < 4; i++) c.tick(1 / 60);
    const before = fold(c);
    expect(Math.abs(before.tilt)).toBeGreaterThan(10);
    c.down(2, 320, 420, 2400);
    for (let i = 1; i <= 20; i++) {
      const last = fold(c);
      c.move(2, 320 - 2 * i, 420, 2400 + 16 * i);
      c.tick(1 / 60);
      const now = fold(c);
      expect(Math.max(...now.ends.map((x, end) => Math.abs(x - last.ends[end]!)))).toBeLessThan(12);
    }
    expect(Math.abs(fold(c).tilt - before.tilt)).toBeLessThan(2);
  });

  it('a tip pulled far along the edge but little across lies back when let go', () => {
    const c = phone();
    pull(c, [370, 800], [-2, -1], 20);
    for (let i = 1; i <= 95; i++) {
      c.move(1, 330, 780 - 4 * i, 320 + 16 * i);
      c.tick(1 / 60);
    }
    c.up(1, 330, 400, 2300);
    settle(c);
    expect(c.index).toBe(2);
  });

  it('coming back from the middle, the roll’s edge comes under the finger and stays there', () => {
    const c = phone();
    c.down(1, 150, 420, 0);
    for (let i = 1; i <= 60; i++) {
      c.move(1, 150 + 3 * i, 420, i * 16);
      c.tick(1 / 60);
      if (i < 30) continue;
      const { p0, n, r } = c.turns[0]!.axis!;
      expect(Math.abs(W * (p0.x + r * n.x) - (150 + 3 * i))).toBeLessThan(2);
    }
  });
});

describe('One Page shown: a swipe Turns the Page wherever it starts (#508)', () => {
  /** Presses at `x` and drags by `way` px in 10 moves, a frame each; `each` sees every frame once it is a drag. */
  const swipe = (c: TurnController, x: number, way: number, each: () => void = () => {}) => {
    c.down(1, x, 175, 0);
    for (let i = 1; i <= 10; i++) {
      c.move(1, x + (way * i) / 10, 175, i * 10);
      c.tick(1 / 60);
      if ((Math.abs(way) * i) / 10 > DEFAULTS.dragThreshold) each();
    }
    c.up(1, x + way, 175, 110);
    settle(c);
  };
  const at = (turned: number, first = 0) => {
    const c = make();
    c.stage.first = first;
    c.reset(3, turned);
    return c;
  };
  /** Where the held Page's edge is seen (page widths): the roll's, coming back. */
  const edge = (c: TurnController) => {
    const t = c.turns.at(-1)!;
    if (t.dir === 1) return t.s.x.x;
    return t.axis ? t.axis.p0.x + t.axis.r * t.axis.n.x : 0;
  };

  it.each([
    ['left, from the left half', 145, -40, 2],
    ['left, from the left edge zone', 115, -40, 2],
    ['right, from the right half', 155, 40, 0],
    ['right, from the right edge zone', 185, 40, 0],
    ['left, from the right half, as before', 185, -40, 2],
    ['right, from the left half, as before', 115, 40, 0],
  ])('%s', (_, x, way, to) => {
    const c = at(1);
    let pulls = 0;
    c.onPull = () => pulls++;
    swipe(c, x, way);
    expect([c.index, c.turns.length, pulls]).toEqual([to, 0, 1]);
  });

  it.each([
    ['forward', 140, -1, 1],
    ['back', 160, 1, 0],
  ] as const)('the Page comes to the finger in the usual time, with no jump at first: %s', (_, x, way, rest) => {
    const c = at(1);
    c.down(1, x, 175, 0);
    c.tick(1 / 60);
    c.move(1, x + 10 * way, 175, 16);
    c.tick(1 / 60);
    expect(Math.abs(edge(c) - rest)).toBeLessThan(0.15);
    for (let i = 1; i < Math.round(DEFAULTS.catchUp * 60); i++) c.tick(1 / 60);
    expect(edge(c)).toBeCloseTo((x + 10 * way - 100) / 100, 2);
  });

  it('a tap goes by its half, also when the finger slides a little the other way', () => {
    for (const [x, slide, to] of [
      [140, -6, 0],
      [160, 6, 2],
    ] as const) {
      const c = at(1);
      c.down(1, x, 175, 0);
      c.move(1, x + slide, 175, 20);
      c.tick(1 / 60);
      c.up(1, x + slide, 175, 50);
      settle(c);
      expect(c.index).toBe(to);
    }
  });

  it.each([
    ['forward', 'next', 140, -40, 1, 2],
    ['forward', 'next', 140, 40, 1, 1],
    ['back', 'prev', 160, 40, 1, 0],
    ['back', 'prev', 160, -40, 1, 1],
  ] as const)('a Page caught as it Turns %s (%s) stays the one held: from %i by %i', (_, step, x, way, from, to) => {
    const c = at(from);
    c[step]();
    for (let i = 0; i < 5; i++) c.tick(1 / 60);
    const [caught] = c.turns;
    swipe(c, x, way, () => expect(c.turns).toEqual([caught]));
    expect(c.index).toBe(to);
  });

  it.each([
    ['back from the first Page', 1, 160, 40],
    ['on from the last step', 3, 140, -40],
  ])('%s there is nothing to Turn', (_, turned, x, way) => {
    const c = at(turned, 1);
    const before = c.underSheets();
    swipe(c, x, way);
    expect([c.index, c.turns.length]).toEqual([turned, 0]);
    expect(c.underSheets()).toEqual(before);
  });

  it('a finger that slips back on the first Page before it swipes on still Turns it, as before', () => {
    const c = at(1, 1);
    c.down(1, 160, 175, 0);
    for (const [i, x] of [165, 169, 150, 130, 110].entries()) {
      c.move(1, x, 175, 20 * (i + 1));
      c.tick(1 / 60);
    }
    c.up(1, 110, 175, 110);
    settle(c);
    expect(c.index).toBe(2);
  });

  it.each([
    ['right', 160, 10],
    ['right', 160, 16],
    ['left', 130, 10],
  ])('two quick swipes back go back two Pages: from the %s half (%i), %i frames apart', (_, x, frames) => {
    const c = at(3);
    c.reset(3, 2);
    const flick = (t: number) => {
      c.down(1, x, 175, t);
      for (let i = 1; i <= 5; i++) {
        c.move(1, x + 8 * i, 175, t + 16 * i);
        c.tick(1 / 60);
      }
      c.up(1, x + 40, 175, t + 81);
    };
    flick(0);
    for (let i = 0; i < frames; i++) c.tick(1 / 60);
    flick(1000);
    settle(c);
    expect(c.index).toBe(0);
  });

  it('a vertical drag Turns nothing, and the left edge of the screen stays the browser’s', () => {
    for (const [x, dx, dy] of [
      [140, -3, 60],
      [160, 3, 60],
      [10, 60, 0],
      [10, -60, 0],
    ] as const) {
      const c = at(1);
      drag(c, x, 175, dx, dy);
      settle(c);
      expect(c.index, `from ${x} by ${dx}, ${dy}`).toBe(1);
    }
  });

  it('back over the corner the pull hint has lifted: that corner lies down, the Page before comes', () => {
    const c = at(1);
    c.lift({ dir: 1, top: false }, { dx: 0.2, dy: 0.2, up: 8, down: 8 }, 2);
    for (let i = 0; i < 40; i++) c.tick(1 / 60);
    swipe(c, 185, 40);
    expect([c.index, c.turns.length]).toEqual([0, 0]);
  });

  it('on from the left half while the pull hint lifts the corner takes that Page as it lies', () => {
    const c = at(1);
    c.lift({ dir: 1, top: false }, { dx: 0.2, dy: 0.2, up: 8, down: 8 }, 2);
    for (let i = 0; i < 40; i++) c.tick(1 / 60);
    swipe(c, 140, -40, () => expect(c.turns).toHaveLength(1));
    expect(c.index).toBe(2);
  });

  it('a narrow window’s Boards go by the drag too: open the Cover, close it, and back from beside the back Board', () => {
    const boards = (turned: number) => {
      const c = at(turned);
      Object.assign(c.stage, { coverW: 1.02, board: 0.02, back: true, backW: 1.02 });
      return c;
    };
    for (const [turned, x, way, to] of [
      [0, 140, -40, 1],
      [1, 160, 40, 0],
      [2, 160, 40, 1],
      [2, 140, -40, 3],
    ] as const) {
      const c = boards(turned);
      swipe(c, x, way);
      expect(c.index, `${turned} turned, from ${x} by ${way}`).toBe(to);
    }
  });

  it('a Spread’s drags still go by the Page pressed', () => {
    for (const [x, way] of [
      [150, -40],
      [250, 40],
    ] as const) {
      const c = at(1);
      Object.assign(c.stage, {
        layout: 'spread',
        project: (cx: number, cy: number) => ({ x: (cx - 200) / 100, y: (cy - 100) / 100 }),
      });
      swipe(c, x, way);
      expect(c.index).toBe(1);
    }
  });
});
