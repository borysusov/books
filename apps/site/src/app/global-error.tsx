'use client';

import en from '../../messages/en.json';
import './globals.css';

/** Replaces the root layout when it fails, so it cannot know the Site language: English. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <main className="screen message">
          <h1>{en.Error.title}</h1>
          <p className="secondary">{en.Error.body}</p>
          <button type="button" onClick={reset}>
            {en.Error.retry}
          </button>
        </main>
      </body>
    </html>
  );
}
