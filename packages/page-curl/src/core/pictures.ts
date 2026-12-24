// Pictures a host loads ahead for the next viewer. No three.js here, as in pick.ts.

const kept = new Map<string, Promise<HTMLImageElement | null>>();

/**
 * Loads the copy at `url` ahead of a viewer and keeps it for the tab's life. The HTTP cache alone is not enough: the
 * viewer needs a picture twice, as an image and in its Worker, and Safari asked for it anew each time, behind the other
 * Pages, so the Book stood closed for seconds after the Opening (#425). Kept as a blob, both read it from memory.
 * Resolves once it is in, or failed (null, and the next call tries again: the viewer then loads it itself).
 */
export function keepPicture(url: string): Promise<HTMLImageElement | null> {
  const known = kept.get(url);
  if (known) return known;
  const load = async () => {
    const answer = await fetch(url, { priority: 'low' });
    if (!answer.ok) throw new Error(`${answer.status}`);
    const img = new Image();
    img.decoding = 'async';
    img.src = URL.createObjectURL(await answer.blob()); // ponytail: never revoked; a few pictures a Book
    await img.decode();
    return img;
  };
  const picture = load().catch(() => {
    kept.delete(url);
    return null;
  });
  kept.set(url, picture);
  return picture;
}

/** The picture `keepPicture` has, or is loading. */
export const keptPicture = (url: string) => kept.get(url);
