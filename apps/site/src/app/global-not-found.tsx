import Link from 'next/link';
import en from '../../messages/en.json';
import './globals.css';

/** Unprefixed 404s (paths the proxy does not localise, e.g. `/lab/*`, `*.txt`) are in English. There is no single root layout: `[locale]` and `lab` each render `<html>`. */
export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body>
        <main className="screen message">
          <h1>{en.NotFound.title}</h1>
          <p className="secondary">{en.NotFound.body}</p>
          <Link href="/">{en.NotFound.home}</Link>
        </main>
      </body>
    </html>
  );
}
