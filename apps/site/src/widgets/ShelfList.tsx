'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { playHeldTap } from './shelf-early';

let risen = false; // the entrance runs once per page load

/** The Shelf's list, labelled in the Site language: `data-rise` gives the Covers their entrance on the first load only (globals.css). */
export function ShelfList(props: ComponentProps<'ul'>) {
  const t = useTranslations('Home');
  const [rise, setRise] = useState(!risen);
  const ul = useRef<HTMLUListElement>(null);
  useEffect(() => {
    risen = true;
    // a tap before hydration, held by the early script (#384)
    playHeldTap(ul.current!);
  }, []);
  return (
    <ul
      {...props}
      ref={ul}
      aria-label={t('shelf')}
      data-rise={rise || undefined}
      // dropped once the last Cover is up, so a hidden-then-shown Shelf does not rise again
      onAnimationEnd={(e) => e.currentTarget.lastElementChild?.contains(e.target as Node) && setRise(false)}
    />
  );
}
