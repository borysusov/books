import type { MetadataRoute } from 'next';
import { getShelf } from '../books';
import { alternates, siteLocales } from '../i18n/routing';
import { SITE_URL } from '../site-url';

/** A plain file, in the release build too. */
export const dynamic = 'force-static';

/** The home screen and every published Book screen, in each Site language, with the same alternates as its metadata. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = ['', ...(await getShelf()).map((b) => `/books/${b.slug}`)];
  const absolute = (links: Record<string, string>) =>
    Object.fromEntries(Object.entries(links).map(([l, href]) => [l, SITE_URL + href]));
  return paths.flatMap((path) =>
    siteLocales.map((l) => ({
      url: `${SITE_URL}/${l}${path}`,
      alternates: { languages: absolute(alternates(l, path).languages) },
    })),
  );
}
