// The browser's own pinch zoom (#440). No three.js here: the host asks too.

/** The Visitor has zoomed into the page: one finger moves the view then, and Turns work again at normal size. */
export const zoomed = () => (globalThis.window?.visualViewport?.scale ?? 1) > 1.01;

/** What the browser does with fingers on the Book: only a pinch, so drags are the Book's; zoomed in, one finger pans. */
export const touchAction = () => (zoomed() ? 'pan-x pan-y pinch-zoom' : 'pinch-zoom');

/** Calls `fn` on every change of the zoom; returns the way to stop. */
export function onZoom(fn: () => void): () => void {
  const v = globalThis.window?.visualViewport;
  v?.addEventListener('resize', fn);
  return () => v?.removeEventListener('resize', fn);
}

/** Canvas pixels a zoomed Book may take: a phone's memory is small, and at rest its canvas has ~3 million. */
const MOST_PX = 8e6;

/**
 * How many times finer to draw a Book zoomed in `scale` times, on a canvas of `w` × `h` CSS px at `dpr`: as the zoom,
 * less where the canvas would grow past `MOST_PX` or a side past `maxSide`; never coarser than at rest.
 */
export const detailAt = (scale: number, w: number, h: number, dpr: number, maxSide: number) =>
  Math.max(1, Math.min(scale, Math.sqrt(MOST_PX / (w * h)) / dpr, maxSide / (Math.max(w, h) * dpr)));
