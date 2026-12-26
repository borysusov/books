import { expect, it } from 'vitest';
import { layoutShift, numbers, options, report } from './vitals-report.mjs';

const load = (lcp, picture, cls) => ({ lcp, picture, cls });
const row = (...loads) =>
  report([{ screen: 'home screen', size: 'phone', loads }])
    .split('\n')
    .at(-1);

it('marks a number over its limit, and one at the limit as good', () => {
  expect(row(load(2500, 2500, 0.1)).match(/NOT GOOD|good/g)).toEqual(['good', 'good', 'good']);
  expect(row(load(2501, 900, 0)).match(/NOT GOOD|good/g)).toEqual(['NOT GOOD', 'good', 'good']);
  expect(row(load(900, 2501, 0)).match(/NOT GOOD|good/g)).toEqual(['good', 'NOT GOOD', 'good']);
  expect(row(load(900, 900, 0.101)).match(/NOT GOOD|good/g)).toEqual(['good', 'good', 'NOT GOOD']);
});

it('prints the median load, with the lowest and the highest', () => {
  expect(row(load(3000, 1000, 0), load(1000, 900, 0.02), load(1200, 800, 0.01))).toBe(
    '| home screen | phone | 1.20 s (1.00 s to 3.00 s) good | 0.90 s (0.80 s to 1.00 s) good | 0.010 (0.000 to 0.020) good |',
  );
});

it('adds up the shifts of a burst, and takes the largest burst', () => {
  expect(layoutShift([])).toBe(0);
  const shifts = (...all) => all.map(([at, value]) => ({ at, value }));
  expect(layoutShift(shifts([0, 0.05], [900, 0.05], [1900, 0.02]))).toBeCloseTo(0.1); // 1 s of rest ends it
  // a shift every 0.9 s: the burst ends 5 s after its first
  expect(layoutShift(shifts(...Array.from({ length: 8 }, (_, i) => [i * 900, 0.01])))).toBeCloseTo(0.06);
});

it('takes the last largest paint, and the first sharp picture that is large', () => {
  const pictures = [
    { at: 300, area: 900, blurred: true },
    { at: 400, area: 50, blurred: false },
    { at: 500, area: 900, blurred: false },
    { at: 1700, area: 950, blurred: false },
  ];
  const kept = { paints: [200, 1700], pictures, shifts: [], window: 1000 };
  expect(numbers(kept)).toEqual({ lcp: 1700, picture: 500, cls: 0 });
  expect(() => numbers({ ...kept, paints: [] })).toThrow('no Largest Contentful Paint');
  expect(() => numbers({ ...kept, pictures: pictures.slice(0, 2) })).toThrow('no picture');
});

it('loads each screen three times, or as often as asked', () => {
  expect(options([])).toEqual({ runs: 3 });
  expect(options(['--runs', '5'])).toEqual({ runs: 5 });
  expect(() => options(['--runs', '0'])).toThrow('--runs takes a number');
  expect(() => options(['https://example.com'])).toThrow();
});
