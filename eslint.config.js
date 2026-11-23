import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';
import boundaries from './eslint.boundaries.js';

export default defineConfig(
  globalIgnores(['**/node_modules/', '**/dist/', '**/.next/', '**/.turbo/']),
  tseslint.configs.recommended,
  { files: ['**/*.tsx'], extends: [reactHooks.configs.flat.recommended] },
  boundaries,
);
