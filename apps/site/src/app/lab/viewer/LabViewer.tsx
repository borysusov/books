'use client';

import dynamic from 'next/dynamic';

// three.js stays out of the server bundle and out of every other chunk
const PageCurl = dynamic(() => import('@books/page-curl/react').then((m) => m.PageCurl), { ssr: false });

const pages = Array.from({ length: 6 }, (_, i) => `/lab/pages/placeholder-${String(i).padStart(2, '0')}.svg`);

export function LabViewer() {
  return (
    <main
      style={{
        height: '100dvh',
        display: 'grid',
        placeItems: 'center',
        overflow: 'hidden' /* the curl's canvas covers the screen */,
      }}
    >
      <div style={{ width: 'min(100vw, 46.2dvh)', height: '100dvh' }}>
        <PageCurl
          pages={pages}
          end={<p style={{ display: 'grid', placeItems: 'center', height: '100%', margin: 0 }}>End of preview</p>}
        />
      </div>
    </main>
  );
}
