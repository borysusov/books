import type { Page } from '@playwright/test';
import { sealData } from 'iron-session';
import { E2E_OWNER, E2E_SESSION_SECRET } from '../playwright.config';

/** Signs `page` in as the e2e Owner: a session cookie sealed with the test secret, as the callback would set it. */
export async function signInAsOwner(page: Page) {
  const sealed = await sealData({ email: E2E_OWNER, signedInAt: Date.now() }, { password: E2E_SESSION_SECRET, ttl: 30 * 24 * 60 * 60 });
  await page.context().addCookies([{ name: '__Host-owner', value: sealed, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }]);
}
