import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import boundaries from '../../eslint.boundaries.js';

export default defineConfig(...nextVitals, ...nextTs, boundaries, globalIgnores(['.next/**', 'next-env.d.ts', 'public/**']));
