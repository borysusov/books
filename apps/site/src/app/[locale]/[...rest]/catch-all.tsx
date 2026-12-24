import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { notFoundMetadata } from '../not-found-metadata';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  return notFoundMetadata((await params).locale);
}

/** Unknown paths under a locale render `[locale]/not-found` in that Site language. */
export default function CatchAll() {
  notFound();
}
