'use client';

import type { PageCurl as PageCurlType } from '@books/page-curl/react';
import { createElement, useEffect, useState, type ComponentProps } from 'react';
import { bookMoving } from '../../../../opening/book-opens';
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

/** A View Transition (the Opening or its reverse) is running: by its pseudo-class, or its animations where that is missing. */
const transitioning = () => {
  if (bookMoving()) return true;
  try {
    return document.documentElement.matches(':active-view-transition'); // Chrome lists its finished animations on and on
  } catch {} // an older Safari: the animations tell
  return document
    .getAnimations()
    .some((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition'));
};

/**
 * True once no View Transition runs: the curl is hidden until the Opening is over, and the Cover Turns then (#161).
 * False again while Next keeps the Screen hidden, so a kept Screen shown again by an Opening waits too.
 */
export function useAfterTransition() {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    let raf = 0;
    const check = () => (transitioning() ? (raf = requestAnimationFrame(check)) : setAfter(true));
    check();
    return () => {
      cancelAnimationFrame(raf);
      setAfter(false);
    };
  }, []);
  return after;
}

/**
 * True from the frame after the Screen is shown. The curl starts then, during the Opening, so it has its Pages in and
 * drawn when the Cover lands and Turns at once (#239); not in the commit that starts the Opening, whose long task its
 * set-up would lengthen into a stutter at the start of the grow (#157). Its WebGL set-up was made on the Shelf (warmUp).
 */
export function useNextFrame() {
  const [next, setNext] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setNext(true));
    return () => {
      cancelAnimationFrame(raf);
      setNext(false);
    };
  }, []);
  return next;
}

/**
 * The viewer's params under reduced motion: the spring settles within a frame, so a Turn is an instant change (the automatic
 * one too), the Book is large or not, with no zoom between, under a finger too (#426), and no corner lifts (#477, #478).
 */
export const REDUCED = { omega: 1000, jumpZoom: true, lifts: false };
