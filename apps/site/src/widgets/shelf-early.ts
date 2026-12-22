/** What the Shelf's early script (`holdEarlyTaps`) and the hydrated Shelf share, on `window.__shelf`. */
export type ShelfEarly = {
  /** The Book link a tap chose before the Shelf hydrated, played once it has. */
  tap?: string;
  /** The Shelf has hydrated: its links open Books themselves. */
  live?: boolean;
};

declare global {
  interface Window {
    __shelf?: ShelfEarly;
  }
}

/**
 * Runs on the Shelf's list `ul` as soon as the browser has it, before the site's code has loaded: an inline script
 * right after it (#384). A tap on a Book before the Shelf has hydrated is held, its Cover lifted (globals.css
 * `[data-held]`), not followed as a plain link, which reloaded the page with no Opening; the hydrated Shelf plays it
 * (`playHeldTap`), or after 10 s without the site's code, follows. A modified click (a new tab or window) stays the
 * browser's. Self-contained, as it is sent as its own source: it reads nothing from its module.
 */
export function holdEarlyTaps(ul: Element | null): void {
  if (!ul) return;
  const state: ShelfEarly = (window.__shelf ??= {});
  // a document listener for the page's life, not an effect's: it has to be in before React is, and once the Shelf
  // has hydrated (`live`) it does nothing
  document.addEventListener(
    'click',
    (e) => {
      if (state.live || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!a || !ul.contains(a)) return;
      e.preventDefault();
      const href = a.getAttribute('href') ?? undefined;
      state.tap = href;
      for (const li of Array.from(ul.children)) li.toggleAttribute('data-held', li.contains(a));
      // the site's code never came (blocked, failed): the plain link after all, as before
      setTimeout(() => !state.live && state.tap === href && href && location.assign(href), 10_000);
    },
    true,
  );
}

/** From the hydrated Shelf: its links open Books from now on, and a tap held before (`holdEarlyTaps`) opens its Book. */
export function playHeldTap(ul: HTMLElement): void {
  const state: ShelfEarly = (window.__shelf ??= {});
  state.live = true;
  const href = state.tap;
  state.tap = undefined;
  for (const li of Array.from(ul.children)) li.removeAttribute('data-held');
  if (href) ul.querySelector<HTMLAnchorElement>(`a[href="${CSS.escape(href)}"]`)?.click();
}
