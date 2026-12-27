import { afterEach, expect, it, vi } from 'vitest';
import { screenBooks } from './screen-books';

afterEach(() => vi.unstubAllEnvs());

// #503: every Book screen of a build comes through here, so the build stops
it.each([
  ['empty', ''],
  ['not set', undefined],
])('with CONTACT_EMAIL %s, there is no Book screen but an error that names it', (_, value) => {
  vi.stubEnv('CONTACT_EMAIL', value);
  expect(() => screenBooks([])).toThrow(/CONTACT_EMAIL/);
});
