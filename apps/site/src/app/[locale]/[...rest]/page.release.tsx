// The release build's catch-all (#365): one not-found screen per Site language, `/<locale>/404.html`. A static host
// has no catch-all route; Cloudflare Pages serves the nearest `404.html` up the path, so `/pl/missing` gets Polish.
export { default } from './catch-all';

export function generateStaticParams() {
  return [{ rest: ['404'] }];
}
