import { DEFAULTS } from '@books/page-curl/config';
import type { PageCurlHandle } from '@books/page-curl/react';
import { turnSwipe, wheelStep } from '@books/page-curl/wheel';
import { useEffect, type RefObject } from 'react';

/** A Turn asked for while the cube stands in for the viewer (1: on, -1: back): the last one asked for counts. */
export function pendingTurn() {
  let dir: 1 | -1 | 0 = 0;
  let turn: (() => void) | null = null;
  return {
    /** Asks for a Turn: the viewer makes it at once, or as soon as it is up. */
    request(d: 1 | -1) {
      dir = d;
      turn?.();
    },
    /** A sideways wheel event (CSS px, ms) while the cube stands in: Turns as on the viewer, once a swipe, the viewer's share of it included. */
    swipe(dx: number, time: number) {
      const step = wheelStep(turnSwipe, dx, time, DEFAULTS.wheelThreshold);
      if (step) this.request(step);
    },
    /** Nobody wants it any more: the screen goes on to another Book. */
    cancel() {
      dir = 0;
    },
    waits: () => dir !== 0,
    /** The Turn to make now; it is made once. */
    consume() {
      const d = dir;
      dir = 0;
      return d;
    },
    /** What makes the Turn, while a viewer is up. */
    onRequest(f: (() => void) | null) {
      turn = f;
    },
  };
}
export type PendingTurn = ReturnType<typeof pendingTurn>;

/** Makes the pending Turn once the viewer is `up` and its canvas has taken over from the cube's face. */
export function usePendingTurn(pending: PendingTurn, curl: RefObject<PageCurlHandle | null>, up: boolean) {
  useEffect(() => {
    if (!up) return;
    let raf = 0;
    const make = () => {
      cancelAnimationFrame(raf);
      // two frames on, the canvas shows
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          const dir = pending.consume();
          if (dir > 0) curl.current?.next();
          else if (dir < 0) curl.current?.prev();
        });
      });
    };
    pending.onRequest(make);
    if (pending.waits()) make();
    return () => {
      cancelAnimationFrame(raf);
      pending.onRequest(null);
    };
  }, [pending, curl, up]);
}
