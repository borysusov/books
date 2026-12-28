import { useEffect, useEffectEvent } from 'react';

/**
 * Listens on `window` for as long as the component is mounted; `handler` always sees the latest props and state
 * (CODING_STANDARDS.md "A global listener registers once per mount").
 */
export function useWindowEvent<T extends keyof WindowEventMap>(type: T, handler: (e: WindowEventMap[T]) => void) {
  const latest = useEffectEvent(handler);
  useEffect(() => {
    const listener = (e: WindowEventMap[T]) => latest(e);
    window.addEventListener(type, listener);
    return () => window.removeEventListener(type, listener);
  }, [type]);
}
