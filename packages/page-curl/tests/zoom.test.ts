import { afterEach, expect, it, vi } from 'vitest';
import { detailAt, onZoom, touchAction, zoomed } from '../src/core/zoom';

afterEach(() => vi.unstubAllGlobals());
const at = (scale: number) => vi.stubGlobal('window', { visualViewport: Object.assign(new EventTarget(), { scale }) });

it('at normal size only a pinch is the browser’s; zoomed in, one finger moves the view too (#440)', () => {
  at(1);
  expect([zoomed(), touchAction()]).toEqual([false, 'pinch-zoom']);
  at(1.005); // a pinch let go just about where it began
  expect(zoomed()).toBe(false);
  at(2);
  expect([zoomed(), touchAction()]).toEqual([true, 'pan-x pan-y pinch-zoom']);
  vi.stubGlobal('window', {}); // a browser without `visualViewport`
  expect(zoomed()).toBe(false);
  expect(() => onZoom(() => {})()).not.toThrow();
});

it('tells of each change of the zoom until stopped', () => {
  at(1);
  const fn = vi.fn();
  const stop = onZoom(fn);
  window.visualViewport!.dispatchEvent(new Event('resize'));
  stop();
  window.visualViewport!.dispatchEvent(new Event('resize'));
  expect(fn).toHaveBeenCalledOnce();
});

it('a zoomed Book is drawn finer, within the canvas a phone can hold', () => {
  expect(detailAt(1, 391, 845, 3, 4096)).toBe(1);
  expect(detailAt(1.3, 391, 845, 3, 4096)).toBeCloseTo(1.3);
  const most = detailAt(3, 391, 845, 3, 16384);
  expect(most).toBeGreaterThan(1.5);
  expect(391 * 845 * (3 * most) ** 2).toBeLessThanOrEqual(8e6 * 1.001);
  expect(845 * 3 * detailAt(3, 391, 845, 3, 4096)).toBeLessThanOrEqual(4096.001);
  expect(detailAt(3, 2561, 1441, 2, 16384)).toBe(1); // already past it at normal size
});
