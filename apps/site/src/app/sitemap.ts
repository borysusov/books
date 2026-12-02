import type { MetadataRoute } from 'next';
import { getShelf } from '../books';
import { siteLocales } from '../i18n/routing';

const site = process.env.SITE_URL ?? 'http://localhost:3000';

/** The home screen and every published Book screen, in each Site language, with the others as alternates. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = ['', ...(await getShelf()).map((b) => `/books/${b.slug}`)];
  const languages = (path: string) => Object.fromEntries(siteLocales.map((l) => [l, `${site}/${l}${path}`]));
  return paths.flatMap((path) => siteLocales.map((l) => ({ url: `${site}/${l}${path}`, alternates: { languages: languages(path) } })));
}
