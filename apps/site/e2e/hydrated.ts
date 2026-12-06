import type { Page } from '@playwright/test';

/**
 * Waits until React has hydrated every button and link. `goto` returns at `load`, which can come before hydration
 * on a slow machine, and a key or click sent to a server-rendered control before then does nothing.
 */
export const hydrated = (page: Page) =>
  page.waitForFunction(() =>
    [...document.querySelectorAll('button, a[href]')].every((el) =>
      Object.keys(el).some((k) => k.startsWith('__reactProps$')),
    ),
  );
