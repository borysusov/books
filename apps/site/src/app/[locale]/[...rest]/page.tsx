import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { notFoundMetadata } from '../not-found-metadata';

/**
 * One not-found screen for each Site language, which the release build writes as `/<locale>/404.html`: its host serves the
 * nearest `404.html` up the path (cloudflare.config.ts), so `/pl/missing` gets Polish.
 */
export function generateStaticParams() {
  return [{ rest: ['404'] }];
}

export async function generateMetadata({ params }: PageProps<'/[locale]/[...rest]'>): Promise<Metadata> {
  return notFoundMetadata((await params).locale);
}

/** Unknown paths under a locale render `[locale]/not-found` in that Site language. */
export default function CatchAll() {
  notFound();
}
