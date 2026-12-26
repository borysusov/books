/** How often the corner lifts by itself in one opening of a Book, when the Visitor does nothing. */
export const LIFTS = 3;

/**
 * Where the hint of one opening stands: `due` before the first lift, then the words, if they come, and `again` while the
 * next lift waits. `left`: the lifts still to come.
 */
export type Hint = { phase: 'due' | 'words' | 'leaving' | 'again' | 'over'; left: number };

export const opened: Hint = { phase: 'due', left: LIFTS };
export const over: Hint = { phase: 'over', left: 0 };

const rest = (left: number): Hint => (left ? { phase: 'again', left } : over);

/** The corner has lifted, with the words or without. */
export const lifted = ({ left }: Hint, words: boolean): Hint =>
  words ? { phase: 'words', left: left - 1 } : rest(left - 1);

/** The words' time is over: first they fade, then they are gone. */
export const fade = (hint: Hint): Hint =>
  hint.phase === 'words' ? { ...hint, phase: 'leaving' } : hint.phase === 'leaving' ? rest(hint.left) : hint;

/** A Page Turns, or is pulled: the last of the hint, but before the first lift, which only waits for the next still Page. */
export const turned = (hint: Hint): Hint => {
  if (hint.phase === 'due') return hint;
  if (hint.phase !== 'words' && !hint.left) return hint; // over, or already on its way out
  return hint.phase === 'again' ? over : { phase: 'leaving', left: 0 };
};
