'use client';

import type { PageCurl as PageCurlType } from '@books/page-curl/react';
import { createElement, useEffect, useState, type ComponentProps } from 'react';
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

/** The Opening is over, or there was none: the browser's View Transition, and on a phone the layer (book-opens.ts). */
const openingOver = () => Promise.allSettled([document.activeViewTransition?.finished, bookGone()]);

/**
 * True once the Opening is over: the curl starts then, so its set-up never stops the movement. False again while Next
 * keeps the Screen hidden, so a kept Screen shown again by an Opening waits too.
 */
export function useAfterOpening() {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    let shown = true;
    void openingOver().then(() => shown && setAfter(true));
    return () => {
      shown = false;
      setAfter(false);
    };
  }, []);
  return after;
}
