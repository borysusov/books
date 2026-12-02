'use client';

import { useEffect, useState, type ComponentProps } from 'react';

let risen = false; // the entrance runs once per page load

/** The Shelf's list: `data-rise` gives the Covers their entrance on the first load only (globals.css). */
export function ShelfList(props: ComponentProps<'ul'>) {
  const [rise, setRise] = useState(!risen);
  useEffect(() => {
    risen = true;
  }, []);
  return (
    <ul
      {...props}
      data-rise={rise || undefined}
      // dropped once the last Cover is up, so a hidden-then-shown Shelf does not rise again
      onAnimationEnd={(e) => e.currentTarget.lastElementChild?.contains(e.target as Node) && setRise(false)}
    />
  );
}
