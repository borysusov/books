import { availableParallelism } from 'node:os';
import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * `pnpm --filter @books/site e2e:stress`: the suite as a loaded CI runner sees it, to reproduce a CI-only failure.
 * WebGL renders in software (SwiftShader) and every core is busy, so frames are slow; more workers than cores.
 */
export default defineConfig(base, {
  globalSetup: './e2e/stress-load.ts',
  fullyParallel: true, // otherwise one worker per file, fewer than the cores
  workers: availableParallelism() + 2,
  use: { launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } },
});
