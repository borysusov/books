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

// the Shelf and the Opening's shared pieces import nothing from the Book page's folder (src/opening/ is neutral)
const neutral = {
  files: ['src/widgets/**', 'src/opening/**'],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            regex: 'books/\\[slug\\]',
            message: "Import shared pieces from src/opening/, not from the Book page's folder.",
          },
        ],
      },
    ],
  },
};

export default defineConfig(
  ...nextVitals,
  ...nextTs,
  boundaries,
  sharedTest,
  neutral,
  globalIgnores(['.next/**', 'out/**', 'next-env.d.ts', 'public/**']),
);
