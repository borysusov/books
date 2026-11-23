'use client';

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { DEFAULTS, type Params } from '../core/config';
import { Viewer, type Rect } from '../core/viewer';

export type PageCurlHandle = {
  next(): void;
  prev(): void;
  /** Jump without animation: 0 = Cover showing, pages.length (single) = end reached. */
  goTo(index: number): void;
};

export type PageCurlProps = {
  /** Page image URLs in order, Cover first. */
  pages: string[];
  layout?: Params['layout'];
  /** Overrides of the tuned defaults. Pass a stable object (memoise it) to avoid re-applying. */
  params?: Partial<Params>;
  /** Number of Sheets turned; equals the Sheet count when the end is reached. */
  onPageChange?(index: number): void;
  /** Shown under the last Sheet once everything is turned (the End card). */
  end?: ReactNode;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<PageCurlHandle>;
};

/**
 * The page-turn viewer as a client component. three.js lives only inside the effect, and cleanup
 * releases the renderer, textures and listeners, so Strict Mode's double mount is safe.
 * Load it with next/dynamic({ ssr: false }) from a client component.
 */
export function PageCurl({ pages, layout = 'single', params, onPageChange, end, className, style, ref }: PageCurlProps) {
  const box = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const onChange = useRef(onPageChange);
  const [endRect, setEndRect] = useState<Rect | null>(null);

  useEffect(() => {
    onChange.current = onPageChange;
  }, [onPageChange]);

  useEffect(() => {
    const v = new Viewer({
      container: box.current!,
      params: { ...DEFAULTS },
      onLayout: setEndRect,
      onPageChange: (i) => onChange.current?.(i),
    });
    viewer.current = v;
    return () => {
      v.dispose();
      viewer.current = null;
    };
  }, []);

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    Object.assign(v.params, params, { layout });
    v.update('layout');
  }, [layout, params]);

  useEffect(() => {
    void viewer.current?.setPages(pages);
  }, [pages]);

  useImperativeHandle(
    ref,
    () => ({
      next: () => viewer.current?.next(),
      prev: () => viewer.current?.prev(),
      goTo: (i) => viewer.current?.goTo(i),
    }),
    [],
  );

  return (
    <div ref={box} className={className} style={{ position: 'relative', width: '100%', height: '100%', ...style }}>
      {end && endRect && (
        <div style={{ position: 'absolute', zIndex: 0, left: endRect.x, top: endRect.y, width: endRect.w, height: endRect.h }}>{end}</div>
      )}
    </div>
  );
}
