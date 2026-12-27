import { expect, it } from 'vitest';
import { newTurn } from '../src/core/turn';

it('newTurn: starts at rest on the side the Sheet lies on, on its way to nowhere yet', () => {
  const g = { x: 0.8, y: 0.4 };
  const image = { x: -0.8, y: 0.4 }; // the grab point's, once the Sheet is over
  for (const [dir, start] of [
    [1, g],
    [-1, image],
  ] as const) {
    const t = newTurn(2, dir, g);
    expect(t).toMatchObject({ sheet: 2, dir, g, gEnd: image, target: null, axis: null, peek: null });
    expect(t.s).toEqual({ x: start, v: { x: 0, y: 0 } });
    expect(t.anchorP).toEqual(start);
    expect(t.s.x).not.toBe(t.g); // a copy: the spring moves it in place
  }
});
