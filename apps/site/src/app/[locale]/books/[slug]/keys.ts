import { useWindowEvent } from '../../../../use-window-event';

/** Keys (and wheel gestures) meant for the Book: not with a modifier (Shift too, on a key), not in a text field, and not while a sheet or menu is open. */
export const forBook = (e: KeyboardEvent | WheelEvent) =>
  !e.defaultPrevented &&
  !e.altKey &&
  !e.ctrlKey &&
  !e.metaKey &&
  !(e instanceof KeyboardEvent && e.shiftKey) && // Shift with an arrow extends a text selection (the End card's text)
  !(e.target as Element).closest?.('[popover], input, textarea, [contenteditable]') &&
  // an open sheet or menu owns the keys, also before focus has moved into it
  !document.querySelector('[role=dialog], [role=menu]');

/** The keys that Turn a Page: ←, →, Page Up and Page Down. */
export function useTurnKeys(turn: (dir: 1 | -1) => void) {
  useWindowEvent('keydown', (e) => {
    if (!forBook(e)) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
    else return;
    e.preventDefault();
  });
}
