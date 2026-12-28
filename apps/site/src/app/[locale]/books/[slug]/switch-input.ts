import { DEFAULTS } from '@books/page-curl/config';
import { scrollsText, swipeAxis, turnSwipe, wheelGesture, wheelStep } from '@books/page-curl/wheel';
import { zoomed } from '@books/page-curl/zoom';
import { useRef, type RefObject } from 'react';
import { useWindowEvent } from '../../../../use-window-event';
import { forBook } from './keys';

/** A vertical wheel swipe Switches once it has gone this far, CSS px: as a sideways one Turns. */
export const WHEEL_THRESHOLD = 40;
/** Browsers make a wheel listener on `window` passive by default; this one cancels. */
const CANCELS = { passive: false };

/** ↑ and ↓, and one vertical wheel or trackpad swipe a Book, Switch (docs/plan.md "Switch input"). */
export function useSwitchKeysAndWheel({
  main,
  up,
  step,
  turn,
}: {
  main: RefObject<HTMLElement | null>;
  /** The canvas shows, and takes the sideways swipes on the Book itself. */
  up: boolean;
  /** One Book down (1) or up (-1). */
  step: (dir: 1 | -1) => void;
  turn: (dir: 1 | -1) => void;
}) {
  useWindowEvent('keydown', (e) => {
    if (!forBook(e) || scrollsText(e.target)) return;
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else return;
    e.preventDefault();
  });

  /** On the Book while the canvas is hidden a sideways swipe Turns, as on the canvas; elsewhere it is the browser's: back and forward. */
  const swipeSideways = (e: WheelEvent, axis: 'x' | 'y' | null, d: number) => {
    const target = e.target as Element;
    if (up || !main.current?.contains(target) || target.closest('.book-turns, .book-dots')) return;
    e.preventDefault();
    const dir = axis && wheelStep(turnSwipe, d, e.timeStamp, DEFAULTS.wheelThreshold);
    if (dir) turn(dir);
  };
  const gesture = useRef(wheelGesture());
  useWindowEvent(
    'wheel',
    (e) => {
      const { axis, d } = swipeAxis(e); // of every event, or a swipe's start is missed
      if (!forBook(e) || zoomed()) return;
      const sideways = axis ? axis === 'x' : Math.abs(e.deltaY) < Math.abs(e.deltaX);
      if (sideways) return swipeSideways(e, axis, d);
      if (scrollsText(e.target)) return; // the End card's text scrolls (#439)
      e.preventDefault(); // the browser must not pull the page (#391)
      if (!axis || !d) return;
      const dir = wheelStep(gesture.current, d, e.timeStamp, WHEEL_THRESHOLD);
      if (dir) step(dir);
    },
    CANCELS,
  );
}
