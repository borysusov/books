import type { NextConfig } from 'next';

const config: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true, // Next 16.4: new Cache Components projects enable both
  // workspace packages ship TypeScript source, so Next compiles them
  transpilePackages: ['@books/page-curl'],
};

export default config;
