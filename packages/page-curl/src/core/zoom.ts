// The browser's own pinch zoom. No three.js here: the host asks too.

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
