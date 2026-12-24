// The release build's catch-all (#365): one not-found screen per Site language, `/<locale>/404.html`. A static host
// has no catch-all route; the Worker serves the nearest `404.html` up the path (cloudflare.config.ts, #381), so
// `/pl/missing` gets Polish.
export { default, generateMetadata } from './catch-all';

export function generateStaticParams() {
  return [{ rest: ['404'] }];
}
