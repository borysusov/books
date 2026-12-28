import type { Box } from '@books/page-curl/frame';
import { useCallback, useState } from 'react';
import { boxOf } from '../../../../opening/face';

/** The Book's box: that of the element `measure` is the ref of, measured before the first paint and at every change of its size. */
export function useBox() {
  const [box, setBox] = useState<Box>();
  const measure = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const update = () => {
      const now = boxOf(el);
      setBox((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now));
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  return { box, measure };
}
