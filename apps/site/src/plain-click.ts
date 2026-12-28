/** A click the site answers itself; with a modifier or another button it is the browser's: a new tab or window. */
export const isPlainClick = (e: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>) =>
  !e.button && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
