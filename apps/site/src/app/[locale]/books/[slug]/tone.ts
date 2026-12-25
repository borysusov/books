// The Board's colours (docs/plan.md "Book frame"), from what the seed takes from the Book's Cover and Back cover.

/** A Book stored before the seed took a tone gets a neutral warm grey. */
export const FALLBACK_TONE = '#8a8178';

/**
 * The open Book's Board either side of the spine: the Cover's exact colour on the left (#208), the Back cover's on the
 * right, or the Cover's again where the Book has none (#468). One Page on a phone lies on the right half.
 */
export const boardColours = ({ tone = FALLBACK_TONE, backTone = tone }: { tone?: string; backTone?: string }) => ({
  left: tone,
  right: backTone,
});
