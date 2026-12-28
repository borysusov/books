import { DEFAULTS } from '@books/page-curl/config';
import { scrollsText, swipeAxis, wheelGesture, wheelStep } from '@books/page-curl/wheel';
import { zoomed } from '@books/page-curl/zoom';
import { useEffect, useEffectEvent, useRef, type PointerEvent, type RefObject } from 'react';
import { useWindowEvent } from '../../../../use-window-event';
import { forBook } from './keys';
import type { PendingTurn } from './pending-turn';
import { WHEEL_THRESHOLD } from './switch';

type Input = {
  main: RefObject<HTMLElement | null>;
  /** The cube stands in for the viewer, now. */
  onCube: () => boolean;
  /** One Book down (1) or up (-1). */
  step: (dir: 1 | -1) => void;
  /** Turns asked for on the cube wait for the viewer. */
  pending: PendingTurn;
};

/** ↑ and ↓, and one vertical wheel or trackpad swipe a Book, Switch (docs/plan.md "Switch input"). */
export function useSwitchKeysAndWheel({ main, onCube, step, pending }: Input) {
  useWindowEvent('keydown', (e) => {
    if (!forBook(e) || scrollsText(e.target)) return;
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else return;
    e.preventDefault();
  });

  /** While the cube stands in, a sideways swipe on the Book waits for the viewer, as a click does; elsewhere it is the browser's: back and forward. */
  const swipeSideways = (e: WheelEvent, axis: 'x' | 'y' | null, d: number) => {
    const target = e.target as Element;
    if (!onCube() || !main.current?.contains(target) || target.closest('.book-turns, .book-dots')) return;
    e.preventDefault();
    if (axis) pending.swipe(d, e.timeStamp);
  };
  const gesture = useRef(wheelGesture());
  const onWheel = useEffectEvent((e: WheelEvent) => {
    const { axis, d } = swipeAxis(e); // of every event, or a swipe's start is missed
    if (!forBook(e) || zoomed()) return;
    const sideways = axis ? axis === 'x' : Math.abs(e.deltaY) < Math.abs(e.deltaX);
    if (sideways) return swipeSideways(e, axis, d);
    if (scrollsText(e.target)) return; // the End card's text scrolls (#439)
    e.preventDefault(); // the browser must not pull the page (#391)
    if (!axis || !d) return;
    const dir = wheelStep(gesture.current, d, e.timeStamp, WHEEL_THRESHOLD);
    if (dir) step(dir);
  });
  useEffect(() => {
    const listener = (e: WheelEvent) => onWheel(e);
    // not passive, which browsers make a wheel listener on `window` by default: it cancels
    window.addEventListener('wheel', listener, { passive: false });
    return () => window.removeEventListener('wheel', listener);
  }, []);
}

/**
 * The pointer handlers for a press on the Book while the cube stands in for the viewer: a click Turns as on the viewer, a
 * swipe Switches or Turns. `clickTurns`: the way a click at `x` Turns the Book, 0 for none.
 */
export function useCubePress({
  onCube,
  step,
  pending,
  clickTurns,
}: Omit<Input, 'main'> & { clickTurns: (x: number) => 1 | -1 | 0 }) {
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  return {
    onPointerDown(e: PointerEvent) {
      const control = (e.target as Element).closest('a, button, [contenteditable]');
      const own = onCube() && e.isPrimary && e.button === 0 && !control && !zoomed();
      press.current = own ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    },
    onPointerUp(e: PointerEvent) {
      const from = press.current;
      press.current = null;
      if (from?.id !== e.pointerId) return;
      const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
      if (Math.hypot(dx, dy) <= DEFAULTS.dragThreshold) {
        const dir = clickTurns(e.clientX);
        if (dir) pending.request(dir);
      } else if (Math.abs(dy) > Math.abs(dx)) step(dy < 0 ? 1 : -1);
      else pending.request(dx < 0 ? 1 : -1);
    },
    onPointerCancel() {
      press.current = null;
    },
  };
}
