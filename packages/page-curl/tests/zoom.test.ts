import { afterEach, expect, it, vi } from 'vitest';
import { onZoom, touchAction, zoomed } from '../src/core/zoom';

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
