import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

/**
 * `RELEASE=1` is the release build (`pnpm release`, ADR-0010, #365): plain files from Next's static export. Static
 * export refuses Cache Components ("PPR cannot be enabled in export mode"), so this build alone runs without them,
 * keeping `'use cache'` through `experimental.useCache`. Route files that need a server (Edit mode, sign-in, `api`,
 * the Web copies' Route Handler) are named `*.server.ts(x)` and are left out of it; a route that differs
 * between the builds has a `*.release.tsx` twin. Dev and e2e are the server build, as before.
 */
export const release = process.env.RELEASE === '1';

const config: NextConfig = release
  ? {
      output: 'export',
      // where the plain files go; Next still builds in `.next`, over a server build's
      distDir: 'out',
      pageExtensions: ['release.tsx', 'tsx', 'ts'],
      // the server build's typecheck (`pnpm check`) covers the code; here the route types lack the server routes
      typescript: { ignoreBuildErrors: true },
      env: { NEXT_PUBLIC_RELEASE: '1' }, // `releaseBuild` (src/release.ts)
      experimental: {
        globalNotFound: true,
        useCache: true,
        // Turbopack's saved work is in `.next` too, for both builds. One that starts from the other's first runs PostCSS
        // with no file name, so it logs "Can't resolve './board.css'", then runs it again rightly (#500)
        turbopackFileSystemCacheForBuild: false,
      },
    }
  : {
      cacheComponents: true,
      partialPrefetching: true, // Next 16.4: new Cache Components projects enable both
      pageExtensions: ['server.tsx', 'server.ts', 'tsx', 'ts'],
      // unprefixed 404s: the one root layout is `[locale]`'s
      experimental: { globalNotFound: true },
    };

// workspace packages ship TypeScript source, so Next compiles them
config.transpilePackages = ['@books/auth', '@books/books', '@books/editor', '@books/page-curl', '@books/ui'];

export default createNextIntlPlugin('./src/i18n/request.ts')(config);
