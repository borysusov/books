import { useEffect, useLayoutEffect, useRef } from 'react';
import { buttonReady, playEarlyPress } from '../widgets/shelf-early';

/**
 * For a button that opens a popup: returns its `ref`. A press on it before React had it, which the home screen's early
 * script keeps (`holdEarlyTaps`), is played once it has (#431).
 */
export function useEarlyPress() {
  const button = useRef<HTMLButtonElement>(null);
  // in the commit that gives the button its handlers, so no press is both kept and answered
  useLayoutEffect(() => {
    if (button.current) buttonReady(button.current);
  }, []);
  // after the effects of the popup's own parts, which are this component's children
  useEffect(() => {
    if (button.current) playEarlyPress(button.current);
  }, []);
  return button;
}
