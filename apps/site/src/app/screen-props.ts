/**
 * The props of a page in a `page.server.tsx` or `page.release.tsx` file (#365). Next's route types count only files
 * named `page.tsx`, so `PageProps<'/…'>` does not know their routes; `P` is the route's params.
 */
export type ScreenProps<P> = { params: Promise<P> };

/** A Screen's params under `[locale]`. */
export type LocaleParams = { locale: string };
/** A Book screen's params. */
export type BookParams = LocaleParams & { slug: string };
