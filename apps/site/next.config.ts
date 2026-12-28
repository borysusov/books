import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

/**
 * `RELEASE=1` is the release build (`pnpm release`, ADR-0010): plain files from Next's static export. Route files that need
 * a server (Edit mode, sign-in, `api`, the Web copies' Route Handler) are named `*.server.ts(x)` and are left out of it.
 * All else is the same as in dev and e2e: no Cache Components, which static export refuses, and `'use cache'` by
 * `experimental.useCache`.
 */
export const release = process.env.RELEASE === '1';

const config: NextConfig = {
  // unprefixed 404s: the one root layout is `[locale]`'s
  experimental: { globalNotFound: true, useCache: true },
  pageExtensions: ['server.tsx', 'server.ts', 'tsx', 'ts'],
  // workspace packages ship TypeScript source, so Next compiles them
  transpilePackages: ['@books/auth', '@books/books', '@books/editor', '@books/page-curl', '@books/ui'],
};

const releaseConfig: NextConfig = {
  ...config,
  output: 'export',
  // where the plain files go; Next still builds in `.next`, over a server build's
  distDir: 'out',
  pageExtensions: ['tsx', 'ts'],
  // the server build's typecheck (`pnpm check`) covers the code; here the route types lack the server routes
  typescript: { ignoreBuildErrors: true },
  experimental: {
    ...config.experimental,
    // Turbopack's saved work is in `.next` too, for both builds. One that starts from the other's first runs PostCSS
    // with no file name, so it logs "Can't resolve './board.css'", then runs it again rightly (#500)
    turbopackFileSystemCacheForBuild: false,
  },
};

export default createNextIntlPlugin('./src/i18n/request.ts')(release ? releaseConfig : config);
