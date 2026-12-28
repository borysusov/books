import type { MetadataRoute } from 'next';
import { SITE_URL } from '../site-url';

/** A plain file, in the release build too. */
export const dynamic = 'force-static';

/** Everything but Edit mode, sign-in and the API. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/*/edit', '/*/sign-in', '/api'] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
