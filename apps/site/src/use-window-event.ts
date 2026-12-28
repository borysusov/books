import { useEffectEvent, useLayoutEffect } from 'react';

/**
 * Listens on `window` from the moment the component shows (an effect would miss a key pressed in its first ms) until it
 * goes; `handler` always sees the latest props and state
 * (CODING_STANDARDS.md "A global listener registers once per mount"). `options`: the same object on every render.
 */
export function useWindowEvent<T extends keyof WindowEventMap>(
  type: T,
  handler: (e: WindowEventMap[T]) => void,
  options?: AddEventListenerOptions,
) {
  const latest = useEffectEvent(handler);
  useLayoutEffect(() => {
    const listener = (e: WindowEventMap[T]) => latest(e);
    window.addEventListener(type, listener, options);
    return () => window.removeEventListener(type, listener, options);
  }, [type, options]);
}
