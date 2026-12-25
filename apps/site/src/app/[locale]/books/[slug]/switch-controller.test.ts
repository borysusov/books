import { expect, test } from 'vitest';
import type { Box } from '@books/page-curl/frame';
import type { VerticalDrag } from '@books/page-curl/react';
import { SwitchController } from './switch-controller';

/**
 * The Switch controller, driven as the Book screen drives it: requests (with the Book's box, measured by the screen),
 * vertical drags, frames of time, and the viewer's "ready". What to show is read back: the Book the screen is on
 * (`index`), the Book in the viewer (`shown`), the running Switch (`switching`: from, to, dir, settled, box) and the
 * cube's turn in quarter turns (`turn`).
 */
const BOX: Box = { w: 300, h: 400 };
const make = (count: number, start = 0) => new SwitchController({ count, start });

/** Frames at 60 fps until `done`, recording the cube's turn of each frame; throws if it takes longer than 5 s. */
const until = (c: SwitchController, done: () => boolean) => {
  const turns: number[] = [];
  for (let i = 0; !done(); i++) {
    if (i > 300) throw new Error('never got there');
    c.tick(1 / 60);
    turns.push(c.turn);
  }
  return turns;
};
const frames = (c: SwitchController, n: number) => {
  const turns: number[] = [];
  for (let i = 0; i < n; i++) {
    c.tick(1 / 60);
    turns.push(c.turn);
  }
  return turns;
};
const move = (dy: number, vy = 0): VerticalDrag => ({ phase: 'move', dy, vy });
const release = (dy: number, vy = 0): VerticalDrag => ({ phase: 'release', dy, vy });

test('one Switch at a time; a request back to its Book turns the cube back from where it is; a queued Switch keeps only the last request', () => {
  // one at a time: a request for another Book while the cube turns starts no second Switch
  let c = make(4);
  c.request(1, BOX);
  expect(c.index).toBe(1);
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: 1, settled: false });
  frames(c, 3);
  c.request(2, BOX);
  c.request(3, BOX); // the last request wins
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: 1 });
  expect(c.index).toBe(1);
  // the first Switch settles, then only the last request runs: from Book 1 straight to Book 3, never to Book 2
  const seen: number[] = [];
  for (let i = 0; i < 600 && !(c.index === 3 && c.switching?.settled); i++) {
    c.tick(1 / 60);
    if (c.switching) seen.push(c.switching.to);
  }
  expect(c.index).toBe(3);
  expect(c.switching).toMatchObject({ from: 1, to: 3, dir: 1, settled: true });
  expect(c.shown).toBe(3);
  expect(seen).not.toContain(2);
  c.ready();
  expect(c.switching).toBeNull();

  // reversal: back to the Book it came from, from where the cube is, with no jump
  c = make(3);
  c.request(1, BOX);
  frames(c, 6);
  const at = c.turn;
  expect(at).toBeGreaterThan(0.02);
  expect(at).toBeLessThan(1);
  c.request(0, BOX);
  expect(c.index).toBe(0);
  expect(c.turn).toBe(at); // turned back from where it is, not restarted
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: 1, settled: false }); // the same Switch, not a new one
  const back = until(c, () => c.switching === null);
  expect(Math.max(...back)).toBeLessThan(1); // never settled on the next Book
  expect(Math.min(...back)).toBeGreaterThan(-0.3); // and no Switch the other way
  expect(back.at(-1)).toBe(0);
  expect(c.index).toBe(0);
  expect(c.shown).toBe(0);

  // and to the other Book of the running Switch: the cube turns on to it again
  c = make(3);
  c.request(1, BOX);
  frames(c, 6);
  c.request(0, BOX);
  frames(c, 2);
  c.request(1, BOX);
  expect(c.index).toBe(1);
  until(c, () => !!c.switching?.settled);
  expect(c.switching).toMatchObject({ from: 0, to: 1, settled: true });
  expect(c.shown).toBe(1);
});

/** Steps `dir` from Book `start`, checks the cube's turn on the way, and returns the controller once it has settled. */
const stepped = (count: number, start: number, dir: 1 | -1, to: number) => {
  const c = make(count, start);
  c.step(dir, BOX);
  expect(c.index).toBe(to);
  expect(c.switching).toMatchObject({ from: start, to, dir, settled: false });
  const turns = until(c, () => !!c.switching?.settled);
  expect(Math.min(...turns.map((t) => t * dir))).toBeGreaterThanOrEqual(0); // never the other way
  expect(turns.at(-1)).toBe(dir);
  expect(c.shown).toBe(to);
  return c;
};

test('a step down from the last Book lands on the first, one up from the first on the last, the cube turning the way of the step (#406)', () => {
  stepped(3, 2, 1, 0);
  stepped(3, 0, -1, 2);
  // round and round: three steps down from the first Book are back on it, each turning on
  const c = make(3);
  for (const to of [1, 2, 0, 1]) {
    c.step(1, BOX);
    expect(c.switching).toMatchObject({ to, dir: 1 });
    until(c, () => !!c.switching?.settled);
    c.ready();
  }
});

test('with two Books a step either way turns in its own direction (#406)', () => {
  stepped(2, 0, 1, 1);
  stepped(2, 0, -1, 1);
  stepped(2, 1, 1, 0);
  stepped(2, 1, -1, 0);

  // two steps the same way are two Switches, though the second goes to the Book the first came from
  let c = make(2);
  c.step(1, BOX);
  frames(c, 6);
  const at = c.turn;
  c.step(1, BOX);
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: 1 });
  until(c, () => c.switching?.from === 1);
  expect(c.switching).toMatchObject({ from: 1, to: 0, dir: 1 });
  until(c, () => !!c.switching?.settled);
  expect([c.index, c.shown]).toEqual([0, 0]);

  // a step the other way turns the cube back from where it is
  c = make(2);
  c.step(1, BOX);
  frames(c, 6);
  c.step(-1, BOX);
  expect(c.turn).toBe(at);
  expect(c.index).toBe(0);
  // and one more, while it turns back, waits for it, then turns on that way
  c.step(-1, BOX);
  expect(c.index).toBe(0);
  until(c, () => c.switching?.dir === -1);
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: -1 });
  until(c, () => !!c.switching?.settled);
  expect([c.index, c.shown]).toEqual([1, 1]);
});

test('a wrapping step made while the cube turns keeps its direction: queued, or back the way it came (#406)', () => {
  // queued: down twice from the last Book but one
  let c = make(3, 1);
  c.step(1, BOX);
  frames(c, 3);
  c.step(1, BOX);
  until(c, () => c.switching?.from === 2);
  expect(c.switching).toMatchObject({ from: 2, to: 0, dir: 1 });
  until(c, () => !!c.switching?.settled);
  expect([c.index, c.shown]).toEqual([0, 0]);

  // turned back mid-way: down from the last Book, then up
  c = make(3, 2);
  c.step(1, BOX);
  frames(c, 6);
  const at = c.turn;
  c.step(-1, BOX);
  expect(c.turn).toBe(at);
  expect(c.switching).toMatchObject({ from: 2, to: 0, dir: 1 });
  until(c, () => c.switching === null);
  expect([c.index, c.shown]).toEqual([2, 2]);
});

test('a Book dot turns the way of the Shelf, also between the first and last Book (#406)', () => {
  let c = make(3);
  c.request(2, BOX);
  expect(c.switching).toMatchObject({ from: 0, to: 2, dir: 1 });
  // a step on from there goes on to the first Book, not back to it
  frames(c, 3);
  c.step(1, BOX);
  until(c, () => c.switching?.from === 2);
  expect(c.switching).toMatchObject({ from: 2, to: 0, dir: 1 });
  c = make(3, 2);
  c.request(0, BOX);
  expect(c.switching).toMatchObject({ from: 2, to: 0, dir: -1 });
});

test('a drag past the last or first Book follows the finger, springs back when short and completes past the threshold (#406)', () => {
  for (const [start, dir, to] of [
    [2, 1, 0],
    [0, -1, 2],
  ] as const) {
    const c = make(3, start);
    c.drag(move(-dir * 0.2 * BOX.h), BOX);
    expect(c.switching).toMatchObject({ from: start, to, dir });
    expect(c.turn).toBeCloseTo(dir * 0.2); // all the way with the finger, not held back
    c.drag(release(-dir * 0.2 * BOX.h), BOX);
    until(c, () => c.switching === null);
    expect([c.index, c.shown]).toEqual([start, start]);

    c.drag(move(-dir * 0.5 * BOX.h), BOX);
    c.drag(release(-dir * 0.5 * BOX.h), BOX);
    expect(c.index).toBe(to);
    until(c, () => !!c.switching?.settled);
    expect(c.shown).toBe(to);
  }
  // two Books, the finger crossing its start: the same Book comes from the other side
  const c = make(2);
  c.drag(move(-0.2 * BOX.h), BOX);
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: 1 });
  c.drag(move(0.2 * BOX.h), BOX);
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: -1 });
  // under reduced motion the release alone changes the Book, the way of the drag
  const r = make(2);
  r.setReduce(true);
  r.drag(move(0.5 * BOX.h), BOX);
  expect(r.switching).toBeNull();
  r.drag(release(0.5 * BOX.h), BOX);
  expect(r.switching).toMatchObject({ from: 0, to: 1, dir: -1, settled: true });
});

test('with one Book there is nowhere to go: the cube bounces back', () => {
  for (const dir of [1, -1] as const) {
    const c = make(1);
    c.step(dir, BOX);
    expect(c.switching).toMatchObject({ from: 0, to: 0, dir });
    const swing = until(c, () => c.switching === null).map((t) => t * dir);
    expect(Math.max(...swing)).toBeGreaterThan(0.02);
    expect(Math.max(...swing)).toBeLessThan(0.3);
    expect(swing.at(-1)).toBeCloseTo(0);
    expect([c.index, c.shown]).toEqual([0, 0]);

    // pulled: the cube is held back, not following the finger all the way, and bounces back
    c.drag(move(-dir * 0.6 * BOX.h), BOX);
    expect(c.turn * dir).toBeGreaterThan(0.02);
    expect(c.turn * dir).toBeLessThan(0.5);
    c.drag(release(-dir * 0.6 * BOX.h, -dir * 2 * BOX.h), BOX);
    until(c, () => c.switching === null);
    expect([c.index, c.shown]).toEqual([0, 0]);
  }
});

test('a vertical drag that starts during a Switch or its loading is skipped until its release', () => {
  // starts during a Switch
  let c = make(3);
  c.request(1, BOX);
  frames(c, 2);
  c.drag(move(-0.1 * BOX.h), BOX); // up: would be the next Book
  expect(c.switching).toMatchObject({ from: 0, to: 1, settled: false });
  until(c, () => !!c.switching?.settled);
  c.ready();
  // the same drag goes on after the Switch is over: still skipped, even a release that would complete a Switch
  for (let i = 2; i <= 6; i++) {
    c.drag(move(-0.1 * i * BOX.h), BOX);
    expect(c.switching).toBeNull();
  }
  c.drag(release(-0.6 * BOX.h, -2 * BOX.h), BOX);
  frames(c, 60);
  expect(c.switching).toBeNull();
  expect([c.index, c.shown]).toEqual([1, 1]);
  // the next drag owns the cube: it follows the finger
  c.drag(move(-0.2 * BOX.h), BOX);
  expect(c.switching).toMatchObject({ from: 1, to: 2, dir: 1 });
  expect(c.turn).toBeCloseTo(0.2);

  // starts while the incoming Book loads (the cube has settled, the viewer is not ready)
  c = make(3);
  c.request(1, BOX);
  until(c, () => !!c.switching?.settled);
  const loading = { ...c.switching };
  c.drag(move(-0.3 * BOX.h), BOX);
  expect(c.switching).toEqual(loading);
  c.ready();
  c.drag(move(-0.5 * BOX.h), BOX);
  c.drag(release(-0.6 * BOX.h, -2 * BOX.h), BOX);
  frames(c, 60);
  expect(c.switching).toBeNull();
  expect(c.index).toBe(1);
});

test('a 0×0 box never leaves a queued Switch fitted wrong (#291)', () => {
  const c = make(3, 2);
  c.request(1, BOX);
  frames(c, 3);
  // measured the frame the canvas is gone: nothing to measure
  c.request(0, { w: 0, h: 0 });
  until(c, () => c.switching?.to === 0);
  expect(c.switching).toMatchObject({ from: 1, to: 0 });
  expect(c.switching!.box.w).toBeGreaterThan(0);
  expect(c.switching!.box.h).toBeGreaterThan(0);
  expect(c.switching!.box).toEqual(BOX);
  until(c, () => !!c.switching?.settled);
  expect([c.index, c.shown]).toEqual([0, 0]);
});

test('two steps with no React render between them Switch two Books (#351)', () => {
  // the arrow keys and the wheel step from the controller's own Book, not from the one React last rendered
  const c = make(4);
  c.step(1, BOX);
  c.step(1, BOX); // same frame: React still shows Book 0
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: 1, settled: false });
  until(c, () => c.switching?.from === 1);
  expect(c.switching).toMatchObject({ from: 1, to: 2, dir: 1 });
  until(c, () => !!c.switching?.settled);
  expect([c.index, c.shown]).toEqual([2, 2]);
});

test('a step made just after a queued Switch has started is measured from the controller’s current Book (#351)', () => {
  const c = make(4);
  c.request(1, BOX);
  frames(c, 3);
  c.request(2, BOX); // queued while the cube turns to Book 1
  until(c, () => c.switching?.from === 1 && !c.switching.settled);
  expect(c.switching).toMatchObject({ from: 1, to: 2, dir: 1, settled: false });
  expect(c.index).toBe(2);
  frames(c, 3);
  const at = c.turn;
  // React may still show Book 1 here; Up steps back from Book 2, the Book the controller is heading to
  c.step(-1, BOX);
  expect(c.index).toBe(1);
  expect(c.turn).toBe(at); // the running Switch turns back from where it is
  expect(c.switching).toMatchObject({ from: 1, to: 2, dir: 1, settled: false }); // not a queued Switch to Book 0
  until(c, () => !!c.switching?.settled);
  // the cube only passed Book 1: the viewer has yet to get it, behind its face
  expect(c.switching).toMatchObject({ from: 2, to: 1, dir: -1, settled: true });
  expect(c.turn).toBe(-1);
  expect([c.index, c.shown]).toEqual([1, 1]);
  c.ready();
  expect(c.switching).toBeNull();
});

test('a request for the Book the cube is turning to drops the step waiting behind it (#432)', () => {
  const twoSteps = () => {
    const c = make(4);
    c.step(1, BOX);
    c.step(1, BOX);
    frames(c, 3);
    return c;
  };
  let c = twoSteps();
  c.request(1, BOX);
  expect(c.switching).toMatchObject({ from: 0, to: 1, dir: 1, settled: false }); // the same Switch goes on
  until(c, () => !c.moving);
  c.ready();
  frames(c, 60);
  expect(c.switching).toBeNull();
  expect([c.index, c.shown]).toEqual([1, 1]);

  // any other Book: the last one asked for is where it ends
  for (const to of [0, 2, 3]) {
    c = twoSteps();
    c.request(to, BOX);
    until(c, () => !c.moving);
    expect([c.index, c.shown]).toEqual([to, to]);
  }

  // a further step still waits its turn, counted from that Book
  c = twoSteps();
  c.request(1, BOX);
  c.step(1, BOX);
  until(c, () => !c.moving);
  expect([c.index, c.shown]).toEqual([2, 2]);
});

test('quick steps count one Book each, and one turn with no stop before it goes straight to where they lead', () => {
  const c = make(4);
  const seen: [number, number][] = [];
  c.step(1, BOX);
  let at = frames(c, 3).at(-1)!;
  c.step(1, BOX);
  c.step(1, BOX);
  let n = 0;
  let from = 0;
  while (!c.switching?.settled) {
    c.tick(1 / 60);
    n++;
    const sw = c.switching!;
    if (!seen.some(([f]) => f === sw.from)) seen.push([sw.from, sw.to]);
    // the whole way turned, in quarter turns: always on, and never a jump a fast frame would not make
    const way = (sw.from ? 1 : 0) + c.turn; // Book 3 comes right after Book 1
    if (!sw.settled && sw.to < 3) expect(way).toBeGreaterThan((from ? 1 : 0) + at - 0.02);
    expect(Math.abs(way - ((from ? 1 : 0) + at))).toBeLessThan(0.45);
    [from, at] = [sw.from, c.turn];
  }
  expect(seen).toEqual([
    [0, 1],
    [1, 3],
  ]);
  expect([c.index, c.shown]).toEqual([3, 3]);
  expect(n / 60).toBeLessThan(1);
});

test('steps all the way round, back to the Book the cube already turns to, leave nothing waiting', () => {
  const c = make(3);
  for (let i = 0; i < 4; i++) c.step(1, BOX);
  until(c, () => !!c.switching?.settled);
  expect(c.switching).toMatchObject({ from: 0, to: 1 });
  expect([c.index, c.shown]).toEqual([1, 1]);
});

test('a step back takes the last waiting step away', () => {
  const c = make(4);
  c.step(1, BOX);
  frames(c, 3);
  c.step(1, BOX);
  c.step(-1, BOX);
  until(c, () => !!c.switching?.settled);
  expect([c.index, c.shown]).toEqual([1, 1]);
});

test('the speed a Switch takes over swings it little past its Book', () => {
  const c = make(4);
  c.step(1, BOX);
  frames(c, 2);
  c.step(1, BOX);
  until(c, () => c.switching?.from === 1);
  expect(Math.max(...until(c, () => !!c.switching?.settled))).toBeLessThan(1.15);
});

test('a step made while the cube swings past its Book turns it on at once from there, not back to the Book first', () => {
  const c = make(4);
  c.step(1, BOX);
  until(c, () => c.turn > 1.03);
  const past = c.turn - 1;
  c.step(1, BOX);
  c.tick(1 / 60);
  expect(c.switching).toMatchObject({ from: 1, to: 2, dir: 1 });
  expect(c.turn).toBeGreaterThanOrEqual(past);
  expect(c.turn).toBeLessThan(0.3);
});
