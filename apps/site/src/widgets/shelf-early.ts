/** What the Shelf's early script (`holdRise`, `holdEarlyTaps`) and the hydrated Shelf share, on `window.__shelf`. */
export type ShelfEarly = {
  /** The Book link a tap chose before the Opening could play, played once it can. */
  tap?: string;
  /** Called on each such tap, once the Shelf has hydrated (`loadInOrder`). */
  onTap?: () => void;
  /** The timer that follows a held tap as a plain link, should the site's code never come. */
  late?: ReturnType<typeof setTimeout>;
  /** The Shelf's list whose taps are held. */
  list?: Element;
  /** The Opening can play: the Shelf's links open Books themselves. */
  live?: boolean;
  /** The last press on ⓘ or the language menu before React had its button, played once it has (`useEarlyPress`, #431). */
  press?: { button: Element; at: number };
  /** The buttons React has: they answer a press themselves. */
  ready?: WeakSet<Element>;
};

declare global {
  interface Window {
    __shelf?: ShelfEarly;
  }
}

/**
 * Runs with `holdEarlyTaps`, in the same inline script. The page's HTML starts with the Covers' rise held (`data-wait`,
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
 * right after it (#384). A tap on a Book before its Opening can play smoothly is held, its Cover lifted (globals.css
 * `[data-held]`), not followed: before the Shelf has hydrated it is a plain link, which reloaded the page with no
 * Opening. The hydrated Shelf plays it once it can (`loadInOrder`, `playHeldTap`), or after 10 s without the site's
 * code, follows. A modified click (a new tab or window) stays the browser's. A press on ⓘ or the language menu, which
 * did nothing before React had the button, is kept too (#431), until the Visitor does anything else: only the last
 * press on the page counts. The Shelf runs it again for a list the HTML did not have (it came by a link): the listeners
 * are there once. Self-contained, as it is sent as its own source: it reads nothing from its module.
 */
export function holdEarlyTaps(ul: Element | null): void {
  if (!ul) return;
  const state: ShelfEarly = (window.__shelf ??= {});
  const here = !!state.list;
  state.list = ul;
  if (here) return;
  const ready = (state.ready ??= new WeakSet());
  const drop = () => (state.press = undefined);
  document.addEventListener('keydown', drop, true); // Enter's own click comes after it
  document.addEventListener('scroll', drop, true);
  // a document listener for the page's life, not an effect's: it has to be in before React is, and once the Opening
  // can play (`live`) it does nothing
  document.addEventListener(
    'click',
    (e) => {
      const ul = state.list!;
      drop();
      const button = e.target instanceof Element && e.target.closest('button[aria-haspopup]');
      if (button) {
        if (!ready.has(button)) state.press = { button, at: e.timeStamp };
        state.tap = undefined;
        for (const li of Array.from(ul.children)) li.removeAttribute('data-held');
        return;
      }
      if (state.live || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      // under a View Transition (`rehearse`) the page itself takes the click: the link is found by its place
      const under = (l: Element) => {
        const r = l.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom;
      };
      const a =
        e.target === document.documentElement
          ? Array.from(ul.querySelectorAll('a[href]')).find(under)
          : e.target instanceof Element && e.target.closest('a[href]');
      if (!a || !ul.contains(a)) return;
      e.preventDefault();
      const href = a.getAttribute('href') ?? undefined;
      state.tap = href;
      for (const li of Array.from(ul.children)) li.toggleAttribute('data-held', li.contains(a));
      state.onTap?.();
      // the site's code never came (blocked, failed): the plain link after all, as before
      clearTimeout(state.late);
      state.late = setTimeout(() => !state.live && state.tap === href && href && location.assign(href), 10_000);
    },
    true,
  );
}

/** From the hydrated Shelf: its links open Books from now on, and a tap held before (`holdEarlyTaps`) opens its Book. */
export function playHeldTap(ul: HTMLElement): void {
  const state: ShelfEarly = (window.__shelf ??= {});
  state.live = true;
  clearTimeout(state.late);
  const href = state.tap;
  state.tap = undefined;
  for (const li of Array.from(ul.children)) li.removeAttribute('data-held');
  if (href) ul.querySelector<HTMLAnchorElement>(`a[href="${CSS.escape(href)}"]`)?.click();
}

/** An early press on a button is played at most this long after it, ms: later, what it opens would surprise. */
export const PRESS_KEPT = 5000;

/** React has `button` now: a press on it from here on is its own, not kept (`holdEarlyTaps`). */
export function buttonReady(button: HTMLElement): void {
  window.__shelf?.ready?.add(button);
}

/** Plays the press on `button` kept by `holdEarlyTaps`, if there is one and it is not too old. */
export function playEarlyPress(button: HTMLElement): void {
  const early = window.__shelf;
  const press = early?.press;
  if (press?.button !== button) return;
  early!.press = undefined;
  if (performance.now() - press.at <= PRESS_KEPT) button.click();
}
