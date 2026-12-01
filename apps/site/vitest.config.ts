import { defineConfig } from 'vitest/config';

// next-intl's ESM imports `next/server` without an extension, which Node cannot resolve; let Vite resolve it
export default defineConfig({ test: { server: { deps: { inline: ['next-intl'] } } } });
