import { DEFAULTS } from '@books/page-curl/config';
import { turnSwipe, wheelStep } from '@books/page-curl/wheel';

/** A Turn asked for while the cube stands in for the viewer (1: on, -1: back): the last one asked for counts. */
export function wishedTurn() {
  let dir: 1 | -1 | 0 = 0;
  let act: (() => void) | null = null;
  return {
    /** Asks for a Turn: the viewer makes it at once, or as soon as it is up. */
    ask(d: 1 | -1) {
      dir = d;
      act?.();
    },
    /** A sideways wheel event (CSS px, ms) while the cube stands in: Turns as on the viewer, once a swipe, the viewer's share of it included. */
    swipe(dx: number, time: number) {
      const step = wheelStep(turnSwipe, dx, time, DEFAULTS.wheelThreshold);
      if (step) this.ask(step);
    },
    /** Nobody wants it any more: the screen goes on to another Book. */
    drop() {
      dir = 0;
    },
    waits: () => dir !== 0,
    /** The Turn to make now; it is made once. */
    take() {
      const d = dir;
      dir = 0;
      return d;
    },
    /** What makes the Turn, while a viewer is up. */
    onAsk(f: (() => void) | null) {
      act = f;
    },
  };
}
export type Wish = ReturnType<typeof wishedTurn>;
