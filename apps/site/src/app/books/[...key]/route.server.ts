import { publicStore } from '../../../books';

/** Web copies from the public store, at the paths the manifest names (`/books/<slug>/<hash>-<w>.<ext>`). */
export async function GET(_: Request, { params }: RouteContext<'/books/[...key]'>) {
  const key = `books/${(await params).key.join('/')}`;
  const type = { avif: 'image/avif', webp: 'image/webp' }[key.split('.').pop()!];
  // both stores throw on a key outside their root; anything else (R2 down, wrong keys) is logged, not hidden
  const body = type
    ? await publicStore.get(key).catch((e: Error) => {
        if (!/bad storage key/.test(e.message)) console.error(e);
        return null;
      })
    : null;
  if (!body) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: { 'content-type': type!, 'cache-control': 'public, max-age=31536000, immutable' },
  });
}
