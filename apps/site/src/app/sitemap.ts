import type { MetadataRoute } from 'next';
import { getShelf } from '../books';
import { alternates, siteLocales } from '../i18n/routing';

const site = process.env.SITE_URL ?? 'http://localhost:3000';

/** The home screen and every published Book screen, in each Site language, with the same alternates as its metadata. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = ['', ...(await getShelf()).map((b) => `/books/${b.slug}`)];
  const absolute = (links: Record<string, string>) =>
    Object.fromEntries(Object.entries(links).map(([l, href]) => [l, site + href]));
  return paths.flatMap((path) =>
    siteLocales.map((l) => ({
      url: `${site}/${l}${path}`,
      alternates: { languages: absolute(alternates(l, path).languages) },
    })),
  );
}
