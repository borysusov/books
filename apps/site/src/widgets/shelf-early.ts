/** What the Shelf's early script (`holdRise`, `keepEarlyTaps`) and the hydrated Shelf share, on `window.__shelf`. */
export type ShelfEarly = {
  /** The Book link tapped before the site's code was there, played once it is. */
  tap?: string;
  /** The timer that follows that tap as a plain link, should the site's code never come. */
  late?: ReturnType<typeof setTimeout>;
  /** The site's code is there: the Shelf's links open Books themselves. */
  live?: boolean;
};

declare global {
  interface Window {
    __shelf?: ShelfEarly;
  }
}

/**
 * Runs with `keepEarlyTaps`, in the same inline script. The page's HTML starts with the Covers' rise held (`data-wait`,
 * globals.css); this ends the hold once those on the screen are loaded and drawn once, so pictures rise and not empty
 * places (#384); or after 1 s on a slow line, as their blurred placeholders; or 2 s after they are loaded. Both count
 * from the page's first frame on the screen: a browser just starting loads the page before its window is there (#395).
 * The home screen's text waits with them, so nothing may keep `data-wait` longer: not a picture that fails or never
 * comes, nor a browser without Element Timing. Where this never runs, globals.css ends the hold; under reduced motion it has none. Self-contained too.
 */
export function holdRise(ul: Element | null): void {
  if (!ul || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const rise = () => ul.removeAttribute('data-wait');
  setTimeout(rise, 10_000); // first of all: whatever fails below, the page does not stay blank
  ul.setAttribute('data-wait', 'script'); // from here on this ends the hold, not globals.css
  const covers = Array.from(ul.querySelectorAll('img')).filter((i) => i.getBoundingClientRect().left < innerWidth);
  const timing = PerformanceObserver.supportedEntryTypes.includes('element');
  const shown = new Promise<void>((yes) => {
    if (!timing) return yes();
    new PerformanceObserver((_, seen) => {
      seen.disconnect();
      yes();
    }).observe({ type: 'paint', buffered: true });
  });
  let loaded = false;
  void shown.then(() => setTimeout(() => loaded || rise(), 1000));
  // the pictures drawn once unseen, as a new browser's GPU stops for its first drawing of them: the browser says when
  // they reached the screen (Element Timing); one without it rises two frames on
  const drawn = () => {
    // the pictures are in: a rise let go while the GPU still builds its programs is over before it is seen (#395)
    loaded = true;
    void shown.then(() => setTimeout(rise, 2000));
    for (const i of covers) i.closest('li')?.setAttribute('data-drawn', ''); // one past the edge may still be on its way
    if (!timing) {
      requestAnimationFrame(() => requestAnimationFrame(rise));
      return;
    }
    const left = new Set<Element | null>(covers);
    new PerformanceObserver((list, seen) => {
      for (const e of list.getEntries()) left.delete((e as PerformanceEntry & { element: Element | null }).element);
      if (left.size) return;
      seen.disconnect();
      rise();
    }).observe({ type: 'element', buffered: true });
  };
  void Promise.all(covers.map((i) => i.decode())).then(drawn, rise);
}

/**
 * Runs on the Shelf's list `ul` as soon as the browser has it, before the site's code has loaded: an inline script
 * right after it (#384). A tap on a Book then would follow a plain link, which reloads the page with no Opening: it is
 * kept, and played as soon as the Shelf has hydrated (`playEarlyTap`), or followed after 10 s without the site's code. The
 * last tap counts. A modified click (a new tab or window) stays the browser's. Self-contained, as it is sent as its own source: it reads nothing from its module.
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
      const href = a.getAttribute('href') ?? undefined;
      state.tap = href;
      // the site's code never came (blocked, failed): the plain link after all, as before
      clearTimeout(state.late);
      state.late = setTimeout(() => !state.live && state.tap === href && href && location.assign(href), 10_000);
    },
    true,
  );
}

/**
 * A finger lifts from a Book it did not slide off: that is a tap. Safari sends no click of its own while the Covers rise,
 * nor after a long press. Self-contained, as the early script has it too.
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
  clearTimeout(state.late);
  const href = state.tap;
  state.tap = undefined;
  if (href) ul.querySelector<HTMLAnchorElement>(`a[href="${CSS.escape(href)}"]`)?.click();
}

/** The page's inline script, right after the Shelf's list: the functions above that read nothing from this module, run on it. */
export const earlyScript = () =>
  `{ const list = document.currentScript.previousElementSibling;
(${holdRise.toString()})(list);
(${keepEarlyTaps.toString()})(list);
list.addEventListener('touchend', ${tapOnLift.toString()}); }`;
