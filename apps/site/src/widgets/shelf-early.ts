/** What the Shelf's early script (`rise`, `keepEarlyTaps`) and the hydrated Shelf share, on `window.__shelf`. */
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
 * The Covers' entrance, once in a page load. The CSS animates it, after a wait of 1 s (home.css `shelf-rise`): here that wait
 * ends as soon as the pictures on the screen are in, or have failed, so pictures rise and not empty places. Without this script,
 * or on a slow line, they rise at the wait's own end. Self-contained, as `keepEarlyTaps` is.
 */
export async function rise(ul: Element): Promise<void> {
  const parsed = new Promise((yes) => document.addEventListener('DOMContentLoaded', yes)); // the text below the Shelf too
  const seen = Array.from(ul.querySelectorAll('img')).filter((img) => img.getBoundingClientRect().left < innerWidth);
  await Promise.allSettled([parsed, ...seen.map((img) => img.decode())]);
  // drawn once unseen: a new browser stops for its first drawing of them
  await new Promise((yes) => requestAnimationFrame(() => requestAnimationFrame(yes)));
  const waiting = ul.parentElement!.getAnimations({ subtree: true });
  for (const a of waiting) a.currentTime = Math.max(Number(a.currentTime), 1000);
  await Promise.allSettled(waiting.map((a) => a.finished));
  ul.removeAttribute('data-rise');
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
(${rise.toString()})(list);
(${keepEarlyTaps.toString()})(list);
list.addEventListener('touchend', ${tapOnLift.toString()}); }`;
