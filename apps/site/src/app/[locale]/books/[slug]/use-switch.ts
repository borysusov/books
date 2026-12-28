import type { VerticalDrag } from '@books/page-curl/react';
import { useRef, useState } from 'react';
import { bookAt, completes, quartersFrom, type Side } from './drum';
import { useDrum } from './use-drum';

/**
 * The Switch: which Book the screen is on, and the drum that turns to it. A step, a dot or a drag gives the drum another
 * place to turn to, also while it turns, and it passes the Books on the way. `sides`: where each Book stands on the drum
 * now. `onGo`: the screen goes to another Book.
 */
export function useSwitch({
  count,
  start,
  height,
  sides,
  reduce,
  onGo,
}: {
  count: number;
  start: number;
  /** The Book's box: a drag as long as it is a quarter turn. */
  height: number;
  sides: () => Side[];
  reduce: boolean;
  onGo: (book: number) => void;
}) {
  const [index, setIndex] = useState(start);
  const [landed, setLanded] = useState(start);
  const [turning, setTurning] = useState(false);
  const drum = useDrum(start);
  /** The place on the drum the screen is at, or turns to. */
  const goal = useRef(start);
  /** Where a finger took hold of the drum. */
  const held = useRef<number>(null);

  const goTo = (place: number, v?: number) => {
    const book = bookAt(place, count);
    goal.current = place;
    setIndex(book);
    onGo(book);
    const land = () => {
      setTurning(false);
      setLanded(book);
    };
    if (reduce) {
      drum.jumpTo(place);
      return land();
    }
    setTurning(true);
    drum.turnTo(place, sides(), land, v);
  };
  const turnBy = (steps: number) => {
    if (steps && held.current === null) goTo(goal.current + steps);
  };

  return {
    faces: drum.faces,
    /** The Book the screen is on: at once the one the drum turns to. */
    index,
    /** The Book in front when the drum last stood still. */
    landed,
    /** The drum turns, or a finger holds it. */
    turning,
    /** One Book down (1) or up (-1). With one Book there is no Switch. */
    step: (dir: 1 | -1) => turnBy(count > 1 ? dir : 0),
    /** To Book `book`, the shorter way. */
    pick: (book: number) => turnBy(quartersFrom(book, goal.current, count)),
    /** The drum follows the finger, a quarter turn at most; let go, it turns on or springs back. */
    drag({ phase, dy, vy }: VerticalDrag) {
      if (count < 2) return;
      held.current ??= drum.place();
      const way = Math.max(-1, Math.min(1, -dy / height));
      const place = held.current + way;
      if (phase === 'move') {
        if (reduce) return;
        setTurning(true);
        return drum.hold(place, sides());
      }
      held.current = null;
      const v = -vy / height;
      const on = phase === 'release' && completes(way, v);
      goTo(on ? (way > 0 ? Math.ceil(place) : Math.floor(place)) : goal.current, v);
    },
  };
}
