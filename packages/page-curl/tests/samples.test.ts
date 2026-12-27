import { describe, expect, it } from 'vitest';
import { lastWay, trim } from '../src/core/samples';

const s = (t: number, cx: number, cy = 0) => ({ t, cx, cy });

describe('trim', () => {
  it('begins where the pointer was at the start, between two moves', () => {
    const samples = [s(0, 0), s(40, 40, 20), s(80, 120, 60), s(120, 130)];
    trim(samples, 50);
    expect(samples).toEqual([s(50, 60, 30), s(80, 120, 60), s(120, 130)]);
  });

  it('keeps samples that all came later, and the last one when all are older', () => {
    const later = [s(60, 1), s(70, 2)];
    trim(later, 50);
    expect(later).toEqual([s(60, 1), s(70, 2)]);
    const older = [s(0, 1), s(10, 2)];
    trim(older, 50);
    expect(older).toEqual([s(10, 2)]);
  });
});

describe('lastWay', () => {
  it('is the first and the last sample and the seconds between', () => {
    const samples = [s(0, 1), s(50, 9), s(100, 5)];
    expect(lastWay(samples)).toEqual({ a: samples[0], b: samples[2], dt: 0.1 });
  });

  it('tells nothing of 4 ms or less, one sample, or a release with no time', () => {
    expect(lastWay([s(0, 0), s(4, 9)])).toBeNull();
    expect(lastWay([s(0, 0), s(5, 9)])).not.toBeNull();
    expect(lastWay([s(0, 0)])).toBeNull();
    expect(lastWay([s(Infinity, 0)])).toBeNull();
  });
});
