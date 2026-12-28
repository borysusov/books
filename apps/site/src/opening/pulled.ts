/**
 * Whether the Visitor has ever pulled a Page (docs/plan.md "Pull hint"): from then on no Book says so in words. Kept in
 * the browser, for every Book; where it keeps nothing, for this tab until it is reloaded.
 */
const KEY = 'pulled';
let inThisTab = false;

export function hasPulled() {
  try {
    return inThisTab || localStorage.getItem(KEY) !== null;
  } catch {
    return inThisTab;
  }
}

export function rememberPulled() {
  if (inThisTab) return;
  inThisTab = true;
  try {
    localStorage.setItem(KEY, '1');
  } catch {} // refused, or full
}
