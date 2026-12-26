import { describe, expect, it } from 'vitest';
import { fade, lifted, LIFTS, opened, over, turned } from './pull-hint';

describe('the hint that a Page can be pulled', () => {
  it('lifts the corner three times, with the words only at the first', () => {
    let hint = lifted(opened, true);
    expect(hint.phase).toBe('words');
    hint = fade(hint);
    expect(hint.phase).toBe('leaving');
    hint = fade(hint);
    expect(hint).toEqual({ phase: 'again', left: LIFTS - 1 });
    hint = lifted(hint, false);
    expect(hint).toEqual({ phase: 'again', left: 1 });
    expect(lifted(hint, false)).toEqual(over);
  });

  it('without the words waits for the next lift at once', () => {
    expect(lifted(opened, false)).toEqual({ phase: 'again', left: LIFTS - 1 });
  });

  it('a Turn before the first lift ends nothing', () => {
    expect(turned(opened)).toBe(opened);
  });

  it('a Turn after a lift is the end: the words fade, and no lift comes again', () => {
    const words = turned(lifted(opened, true));
    expect(words).toEqual({ phase: 'leaving', left: 0 });
    expect(turned(words)).toBe(words); // still Turning: nothing new
    expect(fade(words)).toEqual(over);
    expect(turned(fade(lifted(opened, true)))).toEqual({ phase: 'leaving', left: 0 });
    expect(turned(lifted(opened, false))).toEqual(over);
    expect(turned(over)).toBe(over);
  });

  it('a Turn also sends away words with no lift after them, as with reduced motion (#499)', () => {
    const words = turned(lifted({ phase: 'due', left: 1 }, true));
    expect(words).toEqual({ phase: 'leaving', left: 0 });
    expect(turned(words)).toBe(words);
    expect(fade(words)).toEqual(over);
  });
});
