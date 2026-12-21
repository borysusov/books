// `node scripts/static-serve.mjs <folder> <port>` (#365): serves the release build as Cloudflare Pages does, for e2e
// and `frames:check` on the static build. Only the rules the site meets: `/en` is `en.html`, `/` is `index.html`, a
// query string is ignored, and a missing file gets the nearest `404.html` up its path with status 404.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** The file for a URL path, as Cloudflare Pages picks it: `{ file, status }`, or `{ status: 404 }` with no 404.html. */
export function resolveStatic(root, pathname) {
  const path = normalize(decodeURIComponent(pathname));
  // never outside the folder
  if (!resolve(root, `.${path}`).startsWith(resolve(root))) return { status: 404 };
  const at = join(root, path);
  for (const file of [at, `${at}.html`, join(at, 'index.html')]) if (isFile(file)) return { file, status: 200 };
  for (let dir = path.replace(/\/[^/]*$/, ''); ; dir = dir.replace(/\/[^/]*$/, '')) {
    const file = join(root, dir, '404.html');
    if (isFile(file)) return { file, status: 404 };
    if (!dir) return { status: 404 };
  }
}

if (import.meta.main) {
  const [root, port] = process.argv.slice(2);
  createServer((req, res) => {
    const { file, status } = resolveStatic(root, new URL(req.url, 'http://x').pathname);
    res.writeHead(status, { 'content-type': (file && TYPES[extname(file)]) ?? 'application/octet-stream' });
    res.end(file && req.method !== 'HEAD' ? readFileSync(file) : undefined);
  }).listen(Number(port), () => console.log(`Serving ${root} on http://localhost:${port}`));
}
