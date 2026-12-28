import type { MetadataRoute } from 'next';
import { SITE_URL } from '../site-url';

/** Everything but Edit mode, sign-in and the API. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/*/edit', '/*/sign-in', '/api'] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}

// the release build's static export wants a Route Handler marked static, and under Cache Components only this
// marker is allowed (`dynamic` and `revalidate` are refused, #365)
export function generateStaticParams() {
  return [{}];
}
