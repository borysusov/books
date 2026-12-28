import type { Page } from '@playwright/test';
import { sealData } from 'iron-session';
import { E2E_OWNER, E2E_SESSION_SECRET } from '../playwright.config';

/**
 * Signs `page` in as the e2e Owner: a session cookie sealed with the test secret, as the callback would set it.
 * `age`: signed in so many ms ago; the seal alone says when that session has run out.
 */
export async function signInAsOwner(page: Page, age = 0) {
  const now = Date.now;
  Date.now = () => now() - age;
  const seal = sealData({ email: E2E_OWNER }, { password: E2E_SESSION_SECRET, ttl: 30 * 24 * 60 * 60 });
  const sealed = await seal.finally(() => (Date.now = now));
  await page.context().addCookies([
    {
      name: '__Host-owner',
      value: sealed,
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}
