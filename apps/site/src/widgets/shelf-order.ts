import type { Box } from '@books/page-curl/frame';
import { keepPicture } from '@books/page-curl/pictures';
import { copyUrl } from '../opening/face';
import { loadPicture } from '../opening/Picture';
import { PHONE, WIDE } from '../opening/Opening';
import type { Look } from '../opening/book-opens';
import { glass, phoneOpening } from '../opening/phone';

/** What the Shelf loads ahead of a Book: the Cover and the first Pages, to the first Spread a phone shows (`openingPages`). */
export type Preload = Look;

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

/** And however late after the rise it comes, this long, ms: a press must not seem dead. */
export const TAP_HOLD = 1000;

/**
 * The Shelf's loading order (#384). On a first visit the Covers rise first (`holdRise` starts them), with nothing heavy
 * beside them: in a new browser the curl's set-up holds the GPU, which the page's own frames need too. Once they are up,
 * `graphics` (the curl's code and shaders) and the Books' `pictures` load, one Book after another, the one the Visitor
 * points at (`pointed`) next, and then `play` runs: the links open Books from then on. A tap before that waits for the
 * graphics and its own Book's pictures only, so the Opening and the Cover Turn are one motion: at most `hold` ms from the
 * rise's end or `TAP_HOLD` from the tap, whichever is later (#425). `held` is the place of the tapped Book. Returns its
 * stop.
 */
export function loadInOrder(
  early: { tap?: string; onTap?: () => void },
  steps: {
    risen: Promise<unknown>;
    graphics(): Promise<unknown>;
    books: number;
    pictures(book: number): Promise<unknown>;
    pointed(): number | undefined;
    held(): number;
    play(): void;
  },
  hold = HOLD,
): () => void {
  let over = false;
  const play = () => {
    if (over) return;
    over = true;
    early.onTap = undefined;
    steps.play();
  };
  const loads = new Map<number, Promise<unknown>>();
  const load = (book: number) => {
    const known = loads.get(book) ?? steps.pictures(book).catch(() => {});
    loads.set(book, known);
    return known;
  };
  const inTurn = async () => {
    const left = new Set(Array.from({ length: steps.books }, (_, i) => i));
    while (left.size && !over) {
      const wish = steps.pointed();
      const book = wish !== undefined && left.has(wish) ? wish : [...left][0]!;
      left.delete(book);
      await load(book);
    }
  };
  const loading = steps.risen.then(() => {
    if (over) return; // the Shelf was left: the Book screen loads its own
    // code that never comes must not hold a tap: the Book screen then does what it can
    const graphics = steps.graphics().catch(() => {});
    void Promise.all([graphics, inTurn()]).then(play);
    // from the rise, not the tap: let go in the middle of the graphics' set-up, the Opening is what stops
    return { graphics, longest: after(hold) };
  });
  early.onTap = () => {
    const book = steps.held();
    const seen = after(TAP_HOLD);
    void loading
      .then((l) => l && Promise.race([Promise.all([l.graphics, load(book)]), Promise.all([l.longest, seen])]))
      .then(play);
  };
  if (early.tap) early.onTap();
  return () => {
    over = true;
    early.onTap = undefined;
  };
}
const after = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * The Book screen's box for the Book, guessed on the Shelf from the window (globals.css `.book-screen`): in a small
 * window the Book has the screen less its side padding and a row of controls above and below (#437), on its side less the row
 * below and the back arrow's room; elsewhere less the bar, the Title rows and the Turn row too.
 * ponytail: measured at 1280×800 (52 × 171 px), a small window's from the CSS; a longer Title or a safe area changes it a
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
 * Loads a Book's first Pages, as the copies the viewer will load, and keeps them for it, so the Cover Turns as the Opening
 * lands on a slow connection too (#241). Resolves once they are in, or failed.
 */
export function openingPictures(b: Preload): Promise<unknown> {
  if (matchMedia(PHONE).matches)
    return Promise.all(phoneOpening(b, glass()).map((url) => Promise.all([keepPicture(url), loadPicture(url)])));
  const wide = matchMedia(WIDE).matches;
  const box = guessBox();
  // the Cover and the first Page or Spread: a phone may need later ones
  return Promise.all(b.pages.slice(0, 3).map((_, i) => keepPicture(copyUrl(b, i, wide, box))));
}
