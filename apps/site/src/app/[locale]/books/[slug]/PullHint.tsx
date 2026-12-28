'use client';

import type { PageCurlHandle } from '@books/page-curl/react';
import { useTranslations } from 'next-intl';
import { useState, type AnimationEvent, type CSSProperties, type RefObject } from 'react';
import { hasPulled } from '../../../../opening/pulled';

/**
 * The hint that a Page can be pulled (docs/plan.md "Pull hint", #477): once an open Page has lain still, its corner lifts
 * by itself, three times in all, and at the first a few words stand near it, until the Visitor has ever pulled a Page.
 * Whatever moves the Book ends it; before the first lift, the wait starts again. The CSS keeps the time (phone-book.css
 * `.hint-clock`). For the eyes only: a screen reader's Visitor has nothing to pull.
 */
export function PullHint({
  lying,
  curl,
  className,
  style,
}: {
  /** An open Page lies still. */
  lying: boolean;
  curl: RefObject<PageCurlHandle | null>;
  className: string;
  style?: CSSProperties;
}) {
  const t = useTranslations('Book');
  const [hint, setHint] = useState<'due' | 'lifts' | 'lifts, with words' | 'over'>('due');
  if (hint !== 'due' && hint !== 'over' && !lying) setHint('over');
  if (!lying || hint === 'over') return null;
  /** Not for the words' own animation, inside. */
  const onClock = (act: () => void) => (e: AnimationEvent) => {
    if (e.target === e.currentTarget) act();
  };
  const lift = () => void curl.current?.lift();
  return (
    <div
      className={`hint-clock ${className}`}
      style={style}
      aria-hidden
      onAnimationStart={onClock(() => {
        setHint(hasPulled() ? 'lifts' : 'lifts, with words');
        lift();
      })}
      onAnimationIteration={onClock(lift)}
      onAnimationEnd={onClock(() => setHint('over'))}
    >
      {hint === 'lifts, with words' && <p className="pull-hint">{t('pullHint')}</p>}
    </div>
  );
}
