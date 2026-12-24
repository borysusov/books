import type { Box } from '@books/page-curl/frame';
import type { ImageVariant } from '@books/page-curl/pick';
import { copyUrl } from '../opening/face';
import { WIDE } from '../opening/Opening';

/** What the Shelf loads ahead of a Book: the Pages its Cover Turn shows (the Cover and first Page or Spread). */
export type Preload = { aspect: number; pages: ImageVariant[][] };

/** A tap never waits longer than this for its Opening to be ready, ms from the end of the rise: on a laptop that is ~1550. */
export const HOLD = 1800;

/** Resolves once the Shelf's rise is over: at once with none (reduced motion, or it ended before the Shelf hydrated). */
export const riseOver = (ul: Element): Promise<unknown> =>
  Promise.allSettled(
    ul
      .getAnimations({ subtree: true })
      .filter((a) => (a as CSSAnimation).animationName === 'shelf-rise')
      .map((a) => a.finished),
  );

/**
 * The first visit's loading order (#384). The Covers rise first (`holdRise` starts them), with nothing heavy beside
 * them: in a new browser the curl's set-up holds the GPU, which the page's own frames need too. Once they are up,
 * `graphics` (the curl's code and shaders) and `pictures` (one promise per Book) load, and then `play` runs: the
 * links open Books from then on. A tap before that waits for the graphics and its own Book's pictures only, `HOLD`
 * after the rise at most. `held` is the place of the tapped Book. Returns its stop.
 */
export function loadInOrder(
  early: { tap?: string; onTap?: () => void },
  steps: {
    risen: Promise<unknown>;
    graphics(): Promise<unknown>;
    pictures(): Promise<unknown>[];
    held(): number;
    play(): void;
  },
): () => void {
  let over = false;
  const play = () => {
    if (over) return;
    over = true;
    early.onTap = undefined;
    steps.play();
  };
  const loading = steps.risen.then(() => {
    if (over) return; // the Shelf was left: the Book screen loads its own
    // code that never comes must not hold a tap: the Book screen then does what it can
    const graphics = steps.graphics().catch(() => {});
    const pictures = steps.pictures();
    void Promise.all([graphics, ...pictures]).then(play);
    // from the rise, not the tap: let go in the middle of the graphics' set-up, the Opening is what stops
    const longest = new Promise((done) => setTimeout(done, HOLD));
    return { graphics, pictures, longest };
  });
  early.onTap = () => {
    const book = steps.held();
    void loading.then((l) => l && Promise.race([Promise.all([l.graphics, l.pictures[book]]), l.longest])).then(play);
  };
  if (early.tap) early.onTap();
  return () => {
    over = true;
    early.onTap = undefined;
  };
}

/**
 * The Book screen's box for the Book, guessed on the Shelf from the window (globals.css `.book-screen`): on a phone
 * the Book has the screen less its side padding and a row of controls above and below (#437), on its side less the row
 * below and the back arrow's room; elsewhere less the bar, the Title rows and the Turn row too.
 * ponytail: measured at 1280×800 (52 × 171 px), a phone's from the CSS; a longer Title or a safe area changes it a
 * little, so a copy is missed only when the Book's size sits at a copy's edge. Measure the Book screen if that matters.
 */
export const guessBox = (): Box => {
  const room = { x: 0, y: 0, w: innerWidth, h: innerHeight }; // for the closed Book, whose size alone counts here
  if (matchMedia('(width >= 34rem) and (max-height: 499.98px)').matches)
    return { w: innerWidth - 96, h: innerHeight - 44, room };
  return matchMedia('(width < 40rem), (max-height: 499.98px)').matches
    ? { w: innerWidth - 8, h: innerHeight - 88, room }
    : { w: innerWidth - 52, h: innerHeight - 171, room };
};

/**
 * Loads each Book's first Pages, as the copies the viewer will load, so the Cover Turns as the Opening lands on a slow
 * connection too (#241). A promise per Book: its Pages are in, or failed.
 */
export function openingPictures(books: Preload[]): Promise<unknown>[] {
  const wide = matchMedia(WIDE).matches;
  const box = guessBox();
  return books.map((b) =>
    Promise.all(
      b.pages.map(
        (_, i) =>
          new Promise<void>((done) => {
            const img = new Image();
            img.fetchPriority = 'low';
            img.onload = img.onerror = () => done();
            img.src = copyUrl(b, i, wide, box);
          }),
      ),
    ),
  );
}
