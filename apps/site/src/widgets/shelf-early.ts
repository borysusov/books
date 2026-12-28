/** What the Shelf's early script (`keepEarlyTaps`) and the hydrated Shelf share, on `window.__shelf`. */
export type ShelfEarly = {
  /** The Book link tapped before the site's code was there, played once it is. */
  tap?: string;
  /** The site's code is there: the Shelf's links open Books themselves. */
  live?: boolean;
};

declare global {
  interface Window {
    __shelf?: ShelfEarly;
  }
}

/**
 * Runs on the Shelf's list `ul` as soon as the browser has it, before the site's code has loaded: an inline script
 * right after it (#384). A tap on a Book then would follow a plain link, which reloads the page with no Opening: it is
 * kept, and played as soon as the Shelf has hydrated (`playEarlyTap`). The last tap counts. A modified click (a new tab or window) stays the browser's. Self-contained, as it is sent as its own source: it reads nothing from its module.
 */
export function keepEarlyTaps(ul: Element | null): void {
  if (!ul) return;
  const state: ShelfEarly = (window.__shelf = {});
  // a document listener, not an effect's: it has to be in before React is, and leaves the links alone from then on (`live`)
  document.addEventListener(
    'click',
    (e) => {
      if (state.live || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element && e.target.closest('a[href]');
      if (!a || !ul.contains(a)) return;
      e.preventDefault();
      state.tap = a.getAttribute('href') ?? undefined;
    },
    true,
  );
}

/**
 * A finger lifts from a Book it did not slide off: that is a tap. Safari sends no click of its own after
 * a long press. Self-contained, as the early script has it too.
 */
export function tapOnLift(e: TouchEvent): void {
  // a touch that scrolled the row cannot be cancelled
  if (!e.cancelable || e.defaultPrevented || e.touches.length) return;
  const link = e.target instanceof Element && e.target.closest('a');
  const { clientX, clientY } = e.changedTouches[0]!;
  if (!link || !link.contains(document.elementFromPoint(clientX, clientY))) return;
  e.preventDefault(); // no second click, from the browser
  link.click();
}

/** From the hydrated Shelf: its links open Books from now on, and a tap kept before (`keepEarlyTaps`) opens its Book. */
export function playEarlyTap(ul: HTMLElement): void {
  const state: ShelfEarly = (window.__shelf ??= {});
  state.live = true;
  const href = state.tap;
  state.tap = undefined;
  if (href) ul.querySelector<HTMLAnchorElement>(`a[href="${CSS.escape(href)}"]`)?.click();
}

/** The page's inline script, right after the Shelf's list: the functions above that read nothing from this module, run on it. */
export const earlyScript = () =>
  `{ const list = document.currentScript.previousElementSibling;
(${keepEarlyTaps.toString()})(list);
list.addEventListener('touchend', ${tapOnLift.toString()}); }`;
