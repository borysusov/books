import { bookPlaces, type Box } from '@books/page-curl/frame';
import { useLayoutEffect, useRef } from 'react';
import { boxOf } from '../../../../opening/face';
import { CoverPicture } from '../../../../opening/Opening';
import { shapeOf, type ScreenBook } from './screen-books';

/**
 * The closed Book an Opening lands on: the Shelf's own copy of the Cover, so it waits for no download. It finds its place by
 * itself while the screen has not measured its `box` yet: the View Transition takes its picture of the new screen right
 * after React's first commit, and what a state set there renders comes too late to grow from the Shelf.
 */
export function ArrivingCover({ book, spread, box }: { book: ScreenBook; spread: boolean; box: Box | undefined }) {
  const cover = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const { style, parentElement } = cover.current!;
    const { x, y, w, h } = bookPlaces(shapeOf(book), box ?? boxOf(parentElement!), spread).front.large;
    Object.assign(style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  }, [book, spread, box]);
  return (
    <span ref={cover} className="book-closed">
      <CoverPicture cover={book.cover} spine={book.end.spine} />
    </span>
  );
}
