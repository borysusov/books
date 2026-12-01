import { notFound } from 'next/navigation';

/** Unknown paths under a locale render `[locale]/not-found` in that Site language. */
export default function CatchAll() {
  notFound();
}
