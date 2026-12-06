import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import boundaries from '../../eslint.boundaries.js';

// e2e files take `test` from e2e/test.ts, which fails a test on any page error (#210)
const sharedTest = {
  files: ['e2e/**/*.e2e.ts'],
  rules: {
    'no-restricted-imports': [
      'error',
      { paths: [{ name: '@playwright/test', message: "Import from './test': it fails a test on any page error." }] },
    ],
  },
};

export default defineConfig(
  ...nextVitals,
  ...nextTs,
  boundaries,
  sharedTest,
  globalIgnores(['.next/**', 'next-env.d.ts', 'public/**']),
);
