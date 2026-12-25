/**
 * Whether the Visitor has ever pulled a Page (docs/plan.md "Pull hint"): from then on no Book says so in words. Kept in
 * the browser, for every Book; where it keeps nothing, for this tab until it is reloaded.
 */
const KEY = 'pulled';
let inThisTab = 0;

/** How many times a Page was pulled in this tab: what grew since a Book opened was pulled in that Book. */
export const pulls = () => inThisTab;

export function hasPulled() {
  try {
    return inThisTab > 0 || localStorage.getItem(KEY) !== null;
  } catch {
    return inThisTab > 0;
  }
}

export function rememberPulled() {
  if (inThisTab++) return;
  try {
    localStorage.setItem(KEY, '1');
  } catch {} // refused, or full
}
