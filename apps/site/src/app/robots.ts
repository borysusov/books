import type { MetadataRoute } from 'next';

const site = process.env.SITE_URL ?? 'http://localhost:3000';

/** Everything but Edit mode, sign-in and the API. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/*/edit', '/*/sign-in', '/api'] },
    sitemap: `${site}/sitemap.xml`,
  };
}

// the release build's static export wants a Route Handler marked static, and under Cache Components only this
// marker is allowed (`dynamic` and `revalidate` are refused, #365)
export function generateStaticParams() {
  return [{}];
}
