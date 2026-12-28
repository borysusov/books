import { zoomed } from '@books/page-curl/zoom';

/** A finger that moved less than this is a tap, CSS px. */
const TAP = 10;

/**
 * Turns asked for on a Page that lies still while nothing draws its Turn yet: a tap on the right half of `page` or a swipe to
 * the left calls `turn` with 1, the other way with -1, as the finger lifts. Touch events, as they go on where the finger
 * came down, also when the curl comes over `page`, or `page` goes, meanwhile. Returns the way to stop.
 */
export function watchEarlyTurns(page: HTMLElement, turn: (dir: 1 | -1) => void): () => void {
  let from: Touch | undefined;
  const down = (e: TouchEvent) => {
    const pressed = e.target === page && e.touches.length === 1 && !zoomed(); // two fingers zoom
    from = pressed ? e.touches[0] : undefined;
  };
  const up = (e: TouchEvent) => {
    if (!from || zoomed()) return;
    const { clientX, clientY } = e.changedTouches[0]!;
    const [dx, dy] = [clientX - from.clientX, clientY - from.clientY];
    from = undefined;
    if (Math.hypot(dx, dy) < TAP) turn(clientX > innerWidth / 2 ? 1 : -1);
    else if (Math.abs(dx) > Math.abs(dy)) turn(dx < 0 ? 1 : -1);
  };
  const lose = () => (from = undefined);
  page.addEventListener('touchstart', down, { passive: true });
  page.addEventListener('touchend', up);
  page.addEventListener('touchcancel', lose);
  return () => {
    page.removeEventListener('touchstart', down);
    page.removeEventListener('touchend', up);
    page.removeEventListener('touchcancel', lose);
  };
}
