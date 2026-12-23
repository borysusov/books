/**
 * The px a Book moved between two screenshots (`{ data, width }`, RGBA): how far any side went of the box of what
 * differs from the page's `background` ([r, g, b]) inside `area` ([left, top, right, bottom] px, the right and bottom
 * ones outside it). Throws when it cannot tell (no Book, or one up to every edge of the area, as when the background is
 * not the page's), so a comparison that sees nothing never reads as 0 (#413). `frames:check` runs it in the browser as
 * its own source: it reads nothing from its module.
 */
export function bookMoved(a, b, background, [left, top, right, bottom]) {
  const box = ({ data, width }) => {
    const found = [Infinity, Infinity, -Infinity, -Infinity];
    for (let y = top; y < bottom; y++)
      for (let x = left; x < right; x++) {
        const i = (y * width + x) * 4;
        // up to 8 of 255 in every channel is still the background: a shadow's last, unseen px
        if (background.every((v, c) => Math.abs(data[i + c] - v) <= 8)) continue;
        found[0] = Math.min(found[0], x);
        found[1] = Math.min(found[1], y);
        found[2] = Math.max(found[2], x);
        found[3] = Math.max(found[3], y);
      }
    if (found[2] < 0) throw new Error('Book moved: no Book on the background');
    // up to one edge it is a Book that jumped, cut there, and its other side tells how far
    if (found[0] <= left && found[1] <= top && found[2] >= right - 1 && found[3] >= bottom - 1)
      throw new Error('Book moved: all of it differs from the background, up to every edge');
    return found;
  };
  const [from, to] = [box(a), box(b)];
  return Math.max(...from.map((v, i) => Math.abs(to[i] - v)));
}
