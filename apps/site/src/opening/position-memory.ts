// Where the Visitor has been (docs/plan.md "Position memory"), in memory for this tab only: a reload or a new tab starts over.

/** Pages shown per Book (0 = the Cover, the page count = the End card); a Book not in it is on its Cover. */
const pages = new Map<string, number>();
/** The Shelf has been on screen in this tab, so the browser has its Cover copies: the closed Book costs no download. */
let seen = false;
/** The Book opened last on a phone: the Shelf, which scrolls sideways there, comes back to its Cover. */
let opened: string | undefined;

/** The Pages shown `slug` reopens on: 0 (its Cover) unless the Visitor Turned it since the Shelf last showed. */
export const pageOf = (slug: string) => pages.get(slug) ?? 0;

/** The Visitor has `slug` open at `pagesShown`. */
export const rememberPage = (slug: string, pagesShown: number) => void pages.set(slug, pagesShown);

/** The Shelf shows: every Book is back on its Cover. */
export function showShelf() {
  seen = true;
  pages.clear();
}

/** The Shelf has been on screen in this tab. */
export const shelfSeen = () => seen;

/** The Screen that shows `slug` came by an Opening from the Shelf, on its Cover, which then Turns by itself. */
export const openedFromShelf = (slug: string) => seen && !pages.has(slug);

/** A phone's Book screen shows `slug`. */
export const rememberOpened = (slug: string) => void (opened = slug);
/** The Book the Visitor comes back from, if they do. */
export const cameFrom = () => opened;
