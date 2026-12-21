// `node scripts/static-serve.mjs <folder> <port>` (#365): serves the release build as Cloudflare Pages does, for e2e
// and `frames:check` on the static build. Only the rules the site meets: `/en` is `en.html`, `/` is `index.html`, a
// query string is ignored, a missing file gets the nearest `404.html` up its path with status 404, and caching follows
// Pages: `_headers` rules, else `max-age=0, must-revalidate` with an ETag, which a repeat request revalidates.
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
const DEFAULT_CACHE = 'public, max-age=0, must-revalidate'; // Pages' own, for a file no `_headers` rule names

const isFile = (path) => existsSync(path) && statSync(path).isFile();

/** The file for a URL path, as Cloudflare Pages picks it: `{ file, status }`, or `{ status: 404 }` with no 404.html. */
export function resolveStatic(root, pathname) {
  const path = normalize(decodeURIComponent(pathname));
  // never outside the folder, and never Pages' own config
  if (!resolve(root, `.${path}`).startsWith(resolve(root)) || path === '/_headers') return notFound(root, '/');
  const at = join(root, path);
  for (const file of [at, `${at}.html`, join(at, 'index.html')]) if (isFile(file)) return { file, status: 200 };
  return notFound(root, path);
}

function notFound(root, path) {
  for (let dir = path.replace(/\/[^/]*$/, ''); ; dir = dir.replace(/\/[^/]*$/, '')) {
    const file = join(root, dir, '404.html');
    if (isFile(file)) return { file, status: 404 };
    if (!dir) return { status: 404 };
  }
}

/** Pages' `_headers` file: `[{ pattern, headers }]`, a path line then its indented `Name: value` lines; `*` is a splat. */
export function parseHeaders(text) {
  const rules = [];
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const source = line
        .trim()
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*');
      rules.push({ pattern: new RegExp(`^${source}$`), headers: {} });
    } else {
      const [name, ...value] = line.trim().split(':');
      rules.at(-1).headers[name.trim().toLowerCase()] = value.join(':').trim();
    }
  }
  return rules;
}

/** The headers Pages sends for `pathname`: every matching `_headers` rule over its defaults. */
export function headersFor(rules, pathname) {
  return Object.assign(
    { 'cache-control': DEFAULT_CACHE },
    ...rules.filter((r) => r.pattern.test(pathname)).map((r) => r.headers),
  );
}

if (import.meta.main) {
  const [root, port] = process.argv.slice(2);
  const rules = isFile(join(root, '_headers')) ? parseHeaders(readFileSync(join(root, '_headers'), 'utf8')) : [];
  createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    const { file, status } = resolveStatic(root, pathname);
    const type = (file && TYPES[extname(file)]) ?? 'application/octet-stream';
    if (!file) return res.writeHead(404).end();
    const { size, mtimeMs } = statSync(file);
    const etag = `"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
    const headers = { 'content-type': type, etag, ...(status === 200 && headersFor(rules, pathname)) };
    if (status === 200 && req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
    res.writeHead(status, headers);
    res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
  }).listen(Number(port), () => console.log(`Serving ${root} on http://localhost:${port}`));
}
