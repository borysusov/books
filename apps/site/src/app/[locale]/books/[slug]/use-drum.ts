import { useEffect, useRef } from 'react';
import { drumPath, faceAt, springAt, type Motion, type Side } from './drum';

/** A turn the browser runs: one animation for each Book's face. */
type Turn = { from: Motion; goal: number; animations: Animation[] };

/**
 * The Switch's drum on the screen (drum.ts). At rest nothing is set on its faces, and the CSS shows the front one flat: a
 * 3D layer is resampled also where it faces front (#187).
 */
export function useDrum(start: number) {
  const faces = useRef<(HTMLElement | null)[]>([]);
  /** Where the drum rests, or a finger holds it. */
  const still = useRef(start);
  const turn = useRef<Turn>(null);

  const motion = (): Motion => {
    if (!turn.current) return { x: still.current, v: 0 };
    const { from, goal, animations } = turn.current;
    return springAt(from, goal, Number(animations[0]!.currentTime) / 1000);
  };
  const stopTurn = () => {
    turn.current?.animations.forEach((a) => a.cancel());
    turn.current = null;
  };
  const eachFace = (f: (face: HTMLElement, book: number) => void) => faces.current.forEach((el, i) => el && f(el, i));
  const letGo = () => eachFace(({ style }) => (style.opacity = style.transform = ''));
  useEffect(() => stopTurn, []);

  return {
    faces,
    place: () => motion().x,
    /** A finger holds the drum at `place`. */
    hold(place: number, sides: Side[]) {
      stopTurn();
      still.current = place;
      eachFace(({ style }, book) => {
        const { opacity, transform } = faceAt(book, place, sides);
        Object.assign(style, { opacity: String(opacity), transform });
      });
    },
    /** Turns on to `goal` from wherever it is, at the speed it has or was let go at (`v`). */
    turnTo(goal: number, sides: Side[], onLand: () => void, v?: number) {
      const now = motion();
      const from = { x: now.x, v: v ?? now.v };
      const { faces: paths, duration } = drumPath(from, goal, sides);
      const animations: Animation[] = [];
      eachFace((el, book) => animations.push(el.animate(paths[book]!, { duration, fill: 'forwards' })));
      stopTurn();
      letGo();
      turn.current = { from, goal, animations };
      const [first] = animations;
      if (!first) return; // the screen goes, and the curl has let go of a drag
      first.onfinish = () => {
        stopTurn();
        still.current = goal;
        onLand();
      };
    },
    /** Is at `goal` at once. */
    jumpTo(goal: number) {
      stopTurn();
      letGo();
      still.current = goal;
    },
  };
}
