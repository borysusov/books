import { callback } from '@books/auth';
import type { NextRequest } from 'next/server';

/** Google's redirect after sign-in; protected by `state` and PKCE, not by `Origin` (a top-level GET from Google). */
export function GET(request: NextRequest) {
  return callback(request);
}
