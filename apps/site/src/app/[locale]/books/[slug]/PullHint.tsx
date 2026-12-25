'use client';

import type { PageCurlHandle } from '@books/page-curl/react';
import { zoomed } from '@books/page-curl/zoom';
import { useTranslations } from 'next-intl';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { hasPulled } from '../../../../opening/pulled';

/** How long an open Page lies still before its corner lifts, how long the words stay, and how long they fade (globals.css), ms. */
const STILL_MS = 1000;
const WORDS_MS = 4000;
const FADE_MS = 400;
/** Not now (a dialog is open, the tab hidden, the next Pages not in): asked again after so long, ms. */
const AGAIN_MS = 250;

/** Nobody would see it: another tab, a menu or a dialog over the Book, or a part of it shown close. */
const hidden = () => document.hidden || zoomed() || !!document.querySelector('[role=dialog], [role=menu]');

/**
 * The hint that a Page can be pulled (docs/plan.md "Pull hint", #477): once an open Page has lain still, its corner lifts
 * by itself and a few words stand near it, once each time a Book opens, until the Visitor has pulled a Page. Whatever
 * moves the Book ends it. For the eyes only: a screen reader's Visitor has nothing to pull.
 */
export function PullHint({
  lying,
  here,
  switching = false,
  reduce,
  curl,
  className,
  place,
}: {
  /** An open Page lies still. */
  lying: boolean;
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
  const [phase, setPhase] = useState<'due' | 'words' | 'leaving' | 'over'>(switching ? 'over' : 'due');
  const shown = phase === 'words' || phase === 'leaving';
  if (!here && shown) setPhase('over');
  else if (phase === 'words' && !lying) setPhase('leaving');
  // the Screen went (Next keeps it hidden): when it comes again, a Book opens again
  const again = useEffectEvent(() => !switching && setPhase('due'));
  useEffect(() => {
    if (here) return () => void again();
  }, [here]);

  const due = phase === 'due' && here && lying;
  const play = useEffectEvent(() => {
    if (hasPulled()) setPhase('over');
    else if (hidden() || (!reduce && !curl.current?.lift())) return false;
    else setPhase('words');
    return true;
  });
  useEffect(() => {
    if (!due) return;
    let timer = setTimeout(function ask() {
      if (!play()) timer = setTimeout(ask, AGAIN_MS);
    }, STILL_MS);
    return () => clearTimeout(timer);
  }, [due]);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(
      () => setPhase(phase === 'words' ? 'leaving' : 'over'),
      phase === 'words' ? WORDS_MS : FADE_MS,
    );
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
    <div className={className} aria-hidden data-hint={due ? 'soon' : phase}>
      {shown && (
        <p ref={words} className="pull-hint">
          {t('pullHint')}
        </p>
      )}
    </div>
  );
}
