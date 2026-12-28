// The pictures of the Pages, each loaded once and kept. No three.js here, as in pick.ts: the Shelf loads them ahead too.

const kept = new Map<string, Promise<Blob | null>>();

/** A Release may answer "not found" for a few seconds, and the browser keeps that answer: the second try asks past it. */
async function load(url: string, priority: RequestPriority): Promise<Blob> {
  const answer = await fetch(url, { priority }).catch(() => null);
  if (answer?.ok) return answer.blob();
  const again = await fetch(url, { cache: 'reload' });
  if (!again.ok) throw new Error(`${again.status}`);
  return again.blob();
}

/**
 * The picture at `url`, kept for the tab's life: Safari may ask the network anew for one that only the HTTP cache has.
 * Null when it failed, and the next call tries again.
 */
export function keepPicture(url: string, priority: RequestPriority = 'low'): Promise<Blob | null> {
  const known = kept.get(url);
  if (known) return known;
  const picture = load(url, priority).catch(() => {
    kept.delete(url);
    return null;
  });
  kept.set(url, picture);
  return picture;
}
