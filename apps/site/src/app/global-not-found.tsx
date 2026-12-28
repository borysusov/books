import { buttonVariants } from '@books/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import en from '../../messages/en.json';
import './globals.css';

export const metadata: Metadata = { title: en.NotFound.title };

/** Unprefixed 404s (paths the proxy does not localise, e.g. `*.txt`) are in English. The one root layout is `[locale]`'s, which they never reach. */
export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body>
        <main className="screen message">
          <h1>{en.NotFound.title}</h1>
          <p className="secondary">{en.NotFound.body}</p>
          <Link href="/" className={buttonVariants({ variant: 'link' })}>
            {en.NotFound.home}
          </Link>
        </main>
      </body>
    </html>
  );
}
