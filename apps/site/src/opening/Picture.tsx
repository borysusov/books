'use client';

import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { giveBack, keyOf, loadPicture, newImage, takePicture, type Source } from './picture-store';

/**
 * A picture, whole at once: over its `blur` placeholder until it is in, if no element with it is at hand. A new `source`
 * (a larger copy after a resize) replaces the one shown only once it is in. Give another picture another `key`.
 */
export function Picture({
  source,
  blur,
  fit,
  className = '',
}: {
  source: Source;
  blur?: string;
  fit?: CSSProperties['objectFit'];
  className?: string;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const shown = useRef<{ source: Source; img: HTMLImageElement } | null>(null);
  const key = keyOf(source);
  useLayoutEffect(() => {
    let on = true;
    const show = (img: HTMLImageElement) => {
      const was = shown.current;
      host.current!.replaceChildren(img);
      shown.current = { source, img };
      if (was) giveBack(was.source, was.img);
    };
    if (!shown.current || keyOf(shown.current.source) !== key) {
      const img = takePicture(source);
      if (img) show(img);
      else {
        // nothing sharp to keep: this one shows as it comes
        if (!shown.current) show(newImage(source));
        void loadPicture(source).then(() => {
          if (!on || !shown.current || keyOf(shown.current.source) === key) return;
          const late = takePicture(source);
          if (!late) return;
          dress(late);
          show(late);
        });
      }
    }
    function dress(img: HTMLImageElement) {
      img.className = className;
      img.style.backgroundImage = blur ? `url(${blur})` : '';
      img.style.objectFit = fit ?? '';
    }
    dress(shown.current!.img);
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the source
  }, [key, blur, fit, className]);
  useLayoutEffect(
    () => () => {
      const was = shown.current;
      shown.current = null;
      if (!was) return;
      was.img.remove();
      giveBack(was.source, was.img);
    },
    [],
  );
  return <span ref={host} className="contents" />;
}
