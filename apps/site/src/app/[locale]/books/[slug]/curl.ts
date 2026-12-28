'use client';

import type { PageCurl as PageCurlType } from '@books/page-curl/react';
import { createElement, useEffect, useLayoutEffect, useState, type ComponentProps } from 'react';
import { bookGone } from '../../../../opening/book-opens';
import { loadCurl, loadedCurl } from '../../../../opening/Opening';

// The page-turning code as both Book screens use it: loaded in its own time, and started around the Opening.

/**
 * True once the curl's code is in. Not `next/dynamic` or `lazy`: those suspend on their first render even when the
 * code is in, and React holds a Suspense reveal back ~300 ms, so the Cover sat still that long after the Opening
 * before it Turned (#209).
 */
export function useCurlLoaded() {
  const [loaded, setLoaded] = useState(!!loadedCurl());
  useEffect(() => {
    if (!loaded) void loadCurl().then(() => setLoaded(true));
  }, [loaded]);
  return loaded;
}

/** The curl, rendered only once `useCurlLoaded` is true. */
export function PageCurl(props: ComponentProps<typeof PageCurlType>) {
  const curl = loadedCurl();
  return curl ? createElement(curl.PageCurl, props) : null;
}

/** The Opening has its pictures of both Screens, and moves; or there is none. */
const openingMoves = () => Promise.allSettled([document.activeViewTransition?.ready]);
/** The Opening is over, or there was none: the browser's View Transition, and on a phone the layer (book-opens.ts). */
const openingOver = () => Promise.allSettled([document.activeViewTransition?.finished, bookGone()]);

/** True once `moment` has come for this Screen. A layout effect: React holds the others back until a View Transition ends. */
function usePast(moment: () => Promise<unknown>) {
  const [past, setPast] = useState(false);
  useLayoutEffect(() => {
    let shown = true;
    void moment().then(() => shown && setPast(true));
    return () => {
      shown = false;
    };
  }, [moment]);
  return past;
}
/** True once the Opening moves: the curl is set up meanwhile, unseen, so the Cover Turns as soon as it has landed. */
export const useOpeningMoves = () => usePast(openingMoves);
/** True once the Opening is over. */
export const useAfterOpening = () => usePast(openingOver);
