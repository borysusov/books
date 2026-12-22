/** Resolves once frames come steadily for `ms`: the GPU is done with what it was given. 2 s at most. */
export function steady(ms = 80): Promise<void> {
  return new Promise((done) => {
    const start = performance.now();
    let since = start;
    let last = start;
    const frame = () => {
      const now = performance.now();
      if (now - last > 40) since = now;
      last = now;
      if (now - since >= ms || now - start > 2000) done();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/**
 * Draws once, unseen, what the first Opening and Cover Turn draw and the Shelf does not (#384): in a new browser the
 * GPU builds a program for each new kind of drawing the first time it comes, 0.13–0.3 s a batch, and shows no frame
 * meanwhile. Here nothing moves, so nothing is seen to stop. It is a View Transition from the Shelf's Covers to
 * themselves, with two specks (globals.css `[data-rehearsal]`; a tap goes through it). The new picture of
 * the last Cover, too faint to see, is a hair larger, as the Opening's grows; the others stay in place, as the Opening's
 * starts: the GPU draws the two in different ways. It ends at once, leaving nothing behind, for whatever the Visitor does that has to show: a Book opened, the Shelf
 * swiped, a Book info opened (`endRehearsal`). A tap held for later (`holdEarlyTaps`) lets it finish.
 */
export async function rehearse(covers: HTMLElement[]): Promise<void> {
  const root = document.documentElement;
  if (!document.startViewTransition || document.visibilityState === 'hidden') return;
  if (root.matches(':active-view-transition')) return; // a real one runs, which this would cut short
  root.dataset.rehearsal = '';
  covers.forEach((cover, i) => (cover.style.viewTransitionName = `rehearsal-${cover === covers.at(-1) ? 'grown' : i}`));
  let over = false;
  const t = document.startViewTransition(() => {});
  const seen = () => document.querySelector('.shelf [data-held]') || endRehearsal();
  // once, and at the moment it is asked for: the next transition names these Covers itself
  end = () => {
    if (over) return;
    over = true;
    removeEventListener('scroll', endRehearsal, true);
    document.removeEventListener('click', seen, true);
    for (const cover of covers) cover.style.viewTransitionName = '';
    delete root.dataset.rehearsal;
    t.skipTransition();
  };
  addEventListener('scroll', endRehearsal, true);
  document.addEventListener('click', seen, true); // after `holdEarlyTaps`, which was there first
  try {
    await t.ready;
    if (!over) await steady();
  } finally {
    endRehearsal();
  }
  await t.finished;
}

let end = () => {};
/** Ends the rehearsal, if one runs. */
export const endRehearsal = () => end();
