// One Page shown: which way the fold of a held Page lies (#506). Lengths are in page widths, angles in radians, 0 upright.
//
// The fold used to lie square to the line from the grabbed point to the finger. Early in a pull that line is a few px
// long, so a finger that shakes by 3 px swung it by up to 30°, and a phone's Page, twice as tall as wide, made that a jump
// of 300 px at its ends. Nothing here divides by the pull alone.
import { ONE_PAGE } from './config';

const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** Where a finger holds a Page by its edge. */
export type EdgeHold = {
  /** how far the Page is pulled */
  pull: number;
  /** the finger's way up since it took the Page */
  up: number;
  /** how much of the Page is over and under the finger */
  above: number;
  below: number;
  /** the fold's distance from the spine, which neither of its ends may cross */
  fold: number;
  /** the tilt the Page had when it was taken */
  lean: number;
};

/** The tilt of a Page held by its edge: > 0 folds its upper end further over. */
export function edgeTilt(at: EdgeHold): number {
  const begun = 1 - Math.exp(-at.pull / 0.25); // upright at first, however the finger shakes
  const asked = at.lean - Math.atan(at.up / Math.hypot(ONE_PAGE.shortPull, at.pull)) * begun;
  const end = asked > 0 ? at.above : at.below; // the end that comes nearer to the spine
  const room = Math.atan((0.85 * Math.max(at.fold, 0)) / Math.max(end, 1e-3));
  const most = Math.min(Math.max(rad(ONE_PAGE.maxTilt), Math.abs(at.lean)), room);
  if (most < 1e-6) return 0;
  // what it leaned already stays as it is; only the rest runs softly into the limit
  const lean = Math.min(most, Math.max(-most, at.lean));
  const rest = asked - lean;
  const left = rest > 0 ? most - lean : most + lean;
  return left > 1e-6 ? lean + left * Math.tanh(rest / left) : lean;
}

/**
 * The fold of a Page held by its tip, with the finger `across` and `along` the edge in from the corner: its tilt, and how
 * far the tip is pulled. It lies square to the line from the corner to the finger, so the tip is by the finger.
 */
export function tipFold(across: number, along: number): { tilt: number; pull: number } {
  // the tip reaches no further from the spine's end than the Page is wide
  const far = Math.max(1, Math.hypot(1 - across, along));
  const [x, y] = [Math.max(0, 1 - (1 - across) / far), Math.max(0, along / far)];
  const line = Math.atan((y + ONE_PAGE.tipOutside) / (x + ONE_PAGE.tipOutside));
  const tilt = line / (1 + (line / rad(ONE_PAGE.tipMaxTilt)) ** 8) ** (1 / 8); // a soft limit
  const pull = x * Math.cos(tilt) + y * Math.sin(tilt);
  return { tilt: Math.min(tilt, Math.acos(Math.min(1, 0.55 * pull))), pull }; // the spine stays flat
}
