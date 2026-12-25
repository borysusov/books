'use client';

import type { PageCurlHandle } from '@books/page-curl/react';
import { zoomed } from '@books/page-curl/zoom';
import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { hasPulled, pulls } from '../../../../opening/pulled';
import { fade, lifted, opened, over, turned } from './pull-hint';

/**
 * How long an open Page lies still before its corner first lifts, how long a lift takes, how long the Visitor then does
 * nothing before the next, how long the words stay, and how long they fade (globals.css), ms. The e2e tests know
 * `STILL_MS` and `WORDS_MS` by their number (test.ts, pull-hint.e2e.ts): no other timer has it.
 */
const STILL_MS = 1100;
const LIFT_MS = 1500;
const IDLE_MS = 6000;
const WORDS_MS = 4000;
const FADE_MS = 400;
/** Not now (a dialog is open, the tab hidden, the next Pages not in): asked again after so long, ms. */
const AGAIN_MS = 250;

/** What the Visitor does, or comes back to: the next lift waits from then on. */
const ACTIVITY = ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'visibilitychange'];

/** Nobody would see it: another tab, a menu or a dialog over the Book, or a part of it shown close. */
const hidden = () => document.hidden || zoomed() || !!document.querySelector('[role=dialog], [role=menu]');

/**
 * The hint that a Page can be pulled (docs/plan.md "Pull hint", #477): once an open Page has lain still, its corner lifts
 * by itself, each time a Book opens, and again while the Visitor does nothing, up to three times (pull-hint.ts). A few
 * words stand near it at the first lift, until the Visitor has ever pulled a Page. Whatever moves the Book ends it. For
 * the eyes only: a screen reader's Visitor has nothing to pull.
 */
export function PullHint({
  lying,
  turning,
  here,
  switching = false,
  reduce,
  curl,
  className,
  place,
}: {
  /** An open Page lies still. */
  lying: boolean;
  /** A Page Turns, or is held. */
  turning: boolean;
  /** The Screen shows, its Opening over: each time it comes to show, a Book opens. */
  here: boolean;
  /** A Switch that brings the Book is no opening. */
  switching?: boolean;
  reduce: boolean;
  curl: RefObject<PageCurlHandle | null>;
  className: string;
  /** Puts the words in their place, by measure: at first, and when the window changes. */
  place?: (words: HTMLElement) => void;
}) {
  const t = useTranslations('Book');
  const [hint, setHint] = useState(switching ? over : opened);
  const { phase } = hint;
  const shown = phase === 'words' || phase === 'leaving';
  const next = !here && shown ? over : turning ? turned(hint) : phase === 'words' && !lying ? fade(hint) : hint;
  if (next !== hint) setHint(next);
  /** The pulls before this opening: one more, and the Visitor has pulled in it. */
  const pulledBefore = useRef(pulls());
  // the Screen went (Next keeps it hidden): when it comes again, a Book opens again
  const again = useEffectEvent(() => {
    if (switching) return;
    pulledBefore.current = pulls();
    setHint(opened);
  });
  useEffect(() => {
    if (here) return () => void again();
  }, [here]);

  /** Since when nothing happens: the Visitor did something, or the corner lies down again. */
  const idleFrom = useRef(0);
  useEffect(() => {
    const listener = () => (idleFrom.current = Math.max(idleFrom.current, performance.now()));
    // captured: a control may keep its events to itself
    for (const type of ACTIVITY) window.addEventListener(type, listener, { capture: true, passive: true });
    return () => {
      for (const type of ACTIVITY) window.removeEventListener(type, listener, { capture: true });
    };
  }, []);

  const waits = (phase === 'due' || phase === 'again') && here && lying;
  /** Lifts the corner, or says after how long to ask again, ms. */
  const play = useEffectEvent((): number => {
    const words = phase === 'due' && !hasPulled();
    if (pulls() > pulledBefore.current || (reduce && !words)) {
      setHint(over);
      return 0;
    }
    if (phase === 'again') {
      const rest = idleFrom.current + IDLE_MS - performance.now();
      if (rest > 0) return rest;
      if (document.querySelector('[data-lifted]')) return AGAIN_MS; // the mouse holds it up
    }
    if (hidden() || (!reduce && !curl.current?.lift())) return AGAIN_MS;
    idleFrom.current = performance.now() + LIFT_MS;
    setHint(lifted(reduce ? { ...hint, left: 1 } : hint, words)); // reduced motion: the words, and nothing after them
    return 0;
  });
  useEffect(() => {
    if (!waits) return;
    let timer = setTimeout(function ask() {
      const wait = play();
      if (wait) timer = setTimeout(ask, wait);
    }, STILL_MS);
    return () => clearTimeout(timer);
  }, [waits, hint]);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setHint(fade), phase === 'words' ? WORDS_MS : FADE_MS);
    return () => clearTimeout(timer);
  }, [shown, phase]);

  const words = useRef<HTMLParagraphElement>(null);
  const fit = useEffectEvent(() => {
    if (words.current) place?.(words.current);
  });
  useLayoutEffect(() => {
    if (shown) fit();
  }, [shown]);
  useEffect(() => {
    const listener = () => fit();
    window.addEventListener('resize', listener);
    return () => window.removeEventListener('resize', listener);
  }, []);

  return (
    // `data-hint`: `soon` while an open Page lies still and the hint is about to come
    <div className={className} aria-hidden data-hint={waits && phase === 'due' ? 'soon' : phase}>
      {shown && (
        <p ref={words} className="pull-hint">
          {t('pullHint')}
        </p>
      )}
    </div>
  );
}
