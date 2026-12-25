/**
 * Position memory (docs/plan.md "Position memory") and the Opening hand-off from the Shelf, in memory for this tab
 * only: a reload or a new tab starts over. No React: viewers and Book screens register during render, as Next keeps a
 * Screen it leaves hidden, with no effects, and it is a hidden one the Shelf must reach.
 */

/** Pages shown per Book (0 = the Cover, the page count = the End card); a Book not in it is on its Cover. */
const pages = new Map<string, number>();
/**
 * Puts each Book's viewers back at the Cover. Next shows a Book screen it kept hidden as it was: the Shelf resets every
 * viewer while still hidden, so the Opening lands on the Cover. Reset later, after it is shown, the closed Book would
 * change under the running View Transition, which skips it (#157). One entry per viewer ever mounted in the tab.
 */
const viewers = new Map<string, Set<() => void>>();
/**
 * Puts each Book screen back on the Book of its URL. A Switch moves a screen to another Book in place
 * (`replaceState`), but Next keeps that screen under its first URL: shown again by a tap on that first Book's Cover, it
 * would show the other Book (#209). One entry per Book screen ever mounted in the tab.
 */
const screens = new Set<() => void>();
/** The Shelf has been on screen in this tab, so the browser has its Cover copies: the closed Book costs no download. */
let seen = false;
/** The Visitor has just left the Shelf, and no viewer has taken the Opening yet. */
let pending = false;
/** The Book opened last on a phone: the Shelf, which scrolls sideways there, comes back to its Cover. */
let opened: string | undefined;
/** Openings so far in this tab (times the Visitor left the Shelf). */
let openings = 0;
/** The viewer that took the current Opening: it alone Turns the Cover (docs/plan.md "Opening", #161). */
let taker: object | undefined;

/** The Pages shown `slug` reopens on: 0 (its Cover) unless the Visitor Turned it in this tab. */
export const pageOf = (slug: string) => pages.get(slug) ?? 0;

/** The Visitor has Turned `slug` in this tab (its viewer reported a Page), so its counter shows from the first frame. */
export const hasPage = (slug: string) => pages.has(slug);

/** A viewer reports `slug` at `pagesShown`. */
export const rememberPage = (slug: string, pagesShown: number) => void pages.set(slug, pagesShown);

/** A viewer of `slug`: `reset` puts it back on the Cover. Call in render; calling again with the same `reset` is a no-op. */
export function registerViewer(slug: string, reset: () => void) {
  const set = viewers.get(slug) ?? new Set();
  viewers.set(slug, set.add(reset));
}

/** A Book screen: `reset` puts it back on the Book of its URL. Call in render; calling again is a no-op. */
export const registerScreen = (reset: () => void) => void screens.add(reset);

/** The Shelf shows: every Book back on its Cover, every Book screen back on its URL's Book, and no Opening pending. */
export function showShelf() {
  seen = true;
  pending = false;
  taker = undefined;
  for (const [slug, n] of pages) if (n > 0) for (const reset of viewers.get(slug) ?? []) reset();
  pages.clear();
  for (const reset of screens) reset();
}

/** A phone's Book screen shows `slug`. */
export const rememberOpened = (slug: string) => void (opened = slug);
/** The Book the Visitor comes back from, if they do. */
export const cameFrom = () => opened;

/** The Visitor left the Shelf: the next Book screen came by an Opening. */
export function leaveShelf() {
  openings++;
  pending = true;
  taker = undefined;
}

/** Which Opening is the current one: a viewer acts on `takeOpening`'s answer once per Opening. */
export const openingNumber = () => openings;

/** The Shelf has been on screen in this tab. */
export const shelfSeen = () => seen;

/**
 * Whether `viewer` Turns the Cover after this Opening: true for the first viewer to ask after the Visitor left the
 * Shelf, false for every other (a Switch never Turns it). The same viewer asking again (Strict Mode runs an effect
 * twice) gets the same answer, until the next Opening.
 */
export function takeOpening(viewer: object) {
  if (taker) return taker === viewer;
  if (!pending) return false;
  pending = false;
  taker = viewer;
  return true;
}
