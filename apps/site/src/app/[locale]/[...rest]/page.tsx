import { notFound } from 'next/navigation';

// always not-found: nothing to validate, and validation reports the 404 itself as an error that blocks it (#197)
export const instant = false;

/** Unknown paths under a locale render `[locale]/not-found` in that Site language. */
export default function CatchAll() {
  notFound();
}
