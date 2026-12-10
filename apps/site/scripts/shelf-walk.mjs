/** The Shelf walk: ArrowDown from the first Book to the last, then ArrowUp back, each key with its `at → to` pair. */
export function* shelfWalk(count) {
  let at = 1;
  for (const key of [...Array(count - 1).fill('ArrowDown'), ...Array(count - 1).fill('ArrowUp')]) {
    const to = key === 'ArrowDown' ? at + 1 : at - 1;
    yield { key, at, to };
    at = to;
  }
}
