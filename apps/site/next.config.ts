import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const config: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true, // Next 16.4: new Cache Components projects enable both
  // workspace packages ship TypeScript source, so Next compiles them
  transpilePackages: ['@books/auth', '@books/books', '@books/editor', '@books/page-curl', '@books/ui'],
  // unprefixed 404s: `[locale]` and `lab` are separate root layouts
  experimental: { globalNotFound: true },
};

export default createNextIntlPlugin('./src/i18n/request.ts')(config);
