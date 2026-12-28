'use client';

import { openAt } from '@books/page-curl/frame';
import { Button, ChevronLeftIcon, ChevronRightIcon } from '@books/ui';
import { useTranslations } from 'next-intl';

/** Where a Book lies: the Pages shown, its page count with the Cover, and whether it has a Back cover. */
export type CounterBook = { shown: number; pages: number; hasBack: boolean };

/**
 * The counter's "n / m": its steps are every Sheet turned and the Cover before them; the End card is the last, or the
 * Back cover after it (docs/plan.md "Counter").
 */
const counterAt = ({ shown, pages, hasBack }: CounterBook, spread: boolean) => {
  const { turned, end, back } = openAt(shown, pages, spread, hasBack);
  return { n: turned + 1, m: openAt(pages + 1, pages, spread, hasBack).turned + 1, end, back };
};

/** ‹ n / m ›: the Turn buttons, and between them the counter once it is `known`. */
export function BookTurns({
  book,
  spread,
  known,
  enabled,
  turn,
}: {
  book: CounterBook;
  spread: boolean;
  known: boolean;
  enabled: boolean;
  turn: (dir: 1 | -1) => void;
}) {
  const t = useTranslations('Book');
  const { n, m, end, back } = counterAt(book, spread);
  /** On the End card screen readers hear its title, on the Back cover its name, not "Page 5 of 5". */
  const spoken = () => {
    if (back) return t('backCover');
    if (end) return t('endTitle');
    return t(spread ? 'spread' : 'page', { n, m });
  };
  return (
    <div className="book-turns">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('prev')}
        disabled={!enabled || n === 1}
        focusableWhenDisabled
        onClick={() => turn(-1)}
      >
        <ChevronLeftIcon aria-hidden className="size-6" />
      </Button>
      <p className="book-counter secondary" aria-live="polite">
        {known && (
          <>
            <span aria-hidden>
              {n} / {m}
            </span>
            <span className="sr-only">{spoken()}</span>
          </>
        )}
      </p>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('next')}
        disabled={!enabled || n === m}
        focusableWhenDisabled
        onClick={() => turn(1)}
      >
        <ChevronRightIcon aria-hidden className="size-6" />
      </Button>
    </div>
  );
}
