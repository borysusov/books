import { REDUCE } from '../opening/Opening';

/**
 * After a swipe the row goes on to the next Cover by itself: Safari takes every touch during its own glide (0.75 s) to stop
 * it, and the page never hears of the tap. Returns its stop. (Chrome ends the touch as it scrolls, and glides itself.)
 */
export function glide(list: HTMLElement): () => void {
  let from = { x: 0, left: 0 };
  const down = (e: TouchEvent) => {
    from = { x: e.touches[0]!.clientX, left: list.scrollLeft };
  };
  const up = (e: TouchEvent) => {
    const [first, second] = list.children as unknown as HTMLElement[];
    const scrolled = !e.cancelable && list.scrollLeft !== from.left;
    if (!scrolled || e.touches.length || !second || matchMedia(REDUCE).matches) return;
    const step = second.offsetLeft - first!.offsetLeft;
    const toNext = e.changedTouches[0]!.clientX < from.x;
    const cover = (toNext ? Math.ceil : Math.floor)(list.scrollLeft / step);
    list.scrollTo({ left: cover * step, behavior: 'smooth' });
  };
  list.addEventListener('touchstart', down, { passive: true });
  list.addEventListener('touchend', up);
  return () => {
    list.removeEventListener('touchstart', down);
    list.removeEventListener('touchend', up);
  };
}
