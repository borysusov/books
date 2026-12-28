import type { PageCurlHandle } from '@books/page-curl/react';
import { useEffectEvent, useLayoutEffect, useState, type RefObject } from 'react';

/**
 * Turns a Page (1: on, -1: back) at once, or as soon as the curl is `up`: of the Turns asked for before, it makes the last.
 * `first`: the one it makes with nobody asking.
 */
export function useTurns(curl: RefObject<PageCurlHandle | null>, up: boolean, first: 1 | 0 = 0) {
  const [next, setNext] = useState<1 | 0 | -1>(first);
  const turn = (dir: 1 | -1) => {
    if (!up) setNext(dir);
    else if (dir > 0) curl.current?.next();
    else curl.current?.prev();
  };
  const makeNext = useEffectEvent(() => {
    setNext(0);
    if (next) turn(next);
  });
  // before paint: the Cover Turns in the very frame the canvas takes over from the still picture
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the curl is outside React, and has just come up
    if (up) makeNext();
  }, [up]);
  return {
    turn,
    /** A Turn waits for the curl. */
    waiting: next !== 0,
    /** Nobody wants it any more: the screen goes on to another Book. */
    forget: () => setNext(0),
  };
}
