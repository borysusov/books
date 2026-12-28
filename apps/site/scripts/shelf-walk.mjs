/**
 * The Shelf walk: ArrowDown from the first Book round to it again, then ArrowUp all the way back, each key with its
 * `at → to` pair: every neighbouring pair both ways, the last and the first Book too, as the Shelf goes round (#406).
 * Known limit: for three Books or more; with two, a pair comes up twice and frames:check would keep the later run only.
 */
export function* shelfWalk(count) {
  let at = 1;
  for (const key of [...Array(count).fill('ArrowDown'), ...Array(count).fill('ArrowUp')]) {
    const to = key === 'ArrowDown' ? (at % count) + 1 : at === 1 ? count : at - 1;
    yield { key, at, to };
    at = to;
  }
}
