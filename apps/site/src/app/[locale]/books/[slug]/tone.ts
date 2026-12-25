// The End card's colours (docs/plan.md "End card look"), from what the seed takes from the Book's Cover.

/** A Book stored before the seed took a tone gets a neutral warm grey. */
export const FALLBACK_TONE = '#8a8178';

/**
 * The End card's custom properties for a Book's `tone`: the Board's colour, which is the Cover's exact one (#208). The
 * card with the text is white and its ink one colour in every Book (#458).
 */
export const endCardColours = (tone = FALLBACK_TONE) => ({ '--end-board': tone });
