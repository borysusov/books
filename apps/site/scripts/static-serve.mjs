// `node scripts/static-serve.mjs <folder> <port> [--compress]` (#365, #381): serves the release build as Workers static
// assets does with cloudflare.config.ts's `htmlHandling: 'auto-trailing-slash'` and `notFoundHandling: '404-page'`, for e2e
// and `frames:check` on the static build. Only the rules the site meets: `/en` is `en.html` and `/en.html` or `/en/`
// redirect to it (307, query string kept), as does any path not spelled as encodeURIComponent spells it (`$` →
// `%24`), `/` is `index.html`, a query string is ignored, a missing file gets the
// nearest `404.html` up its path with status 404, and caching follows Workers: `_headers` rules (on a 404 too), else
// `max-age=0, must-revalidate` with an ETag, which a repeat request revalidates. With `--compress` text goes compressed,
// as Cloudflare sends it (brotli, else gzip), so frames:check's throttled first visit downloads what it would from
// Workers (#384); e2e leaves it off, as its timing bounds were set without it (a slow-line Opening test failed 2 in 15
// runs with it, 0 in 20 without).
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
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
const DEFAULT_CACHE = 'public, max-age=0, must-revalidate'; // Workers' own, for a file no `_headers` rule names
const CONFIG = new Set(['/_headers', '/_redirects']); // Workers reads them and never serves them

const isFile = (path) => existsSync(path) && statSync(path).isFile();

/**
 * The answer for a URL path, as Workers static assets picks it with `auto-trailing-slash`: `{ file, status: 200 }`,
 * `{ location, status: 307 }`, or the nearest 404.html, `{ file, status: 404 }` (`{ status: 404 }` with none).
 */
export function resolveStatic(root, pathname) {
  const path = normalize(decodePath(pathname));
  // never outside the folder, and never Workers' own config
  if (!resolve(root, `.${path}`).startsWith(resolve(root)) || CONFIG.has(path)) return notFound(root, '/');
  const answer = pick(root, path);
  // Workers answers only the canonical spelling of a path: each segment through encodeURIComponent. A browser sends
  // `$` as it is, so Next's segment files (`__next.$d$locale.txt`) take a redirect to `%24` first.
  const canonical = encodePath(answer.location ?? path);
  const respelled = answer.file && canonical !== pathname;
  return answer.location || respelled ? { location: canonical, status: 307 } : answer;
}

// the asset Worker's own: per segment, a segment it cannot decode stays as it is
const decodePath = (pathname) =>
  pathname
    .split('/')
    .map((x) => {
      try {
        return decodeURIComponent(x);
      } catch {
        return x;
      }
    })
    .join('/')
    .replace(/\/+/g, '/');
const encodePath = (pathname) => pathname.split('/').map(encodeURIComponent).join('/');

function pick(root, path) {
  const has = (p) => isFile(join(root, p));
  const serve = (p) => ({ file: join(root, p), status: 200 });
  const redirect = (location) => ({ location, status: 307 });
  // `/x/index` and `/x/index.html` → `/x/` (a folder's index.html) or `/x` (x.html)
  for (const suffix of ['/index', '/index.html']) {
    if (!path.endsWith(suffix)) continue;
    const base = path.slice(0, -suffix.length);
    if (has(`${base}/index.html`)) return redirect(`${base}/`);
    if (base && has(`${base}.html`)) return redirect(base);
  }
  if (path.endsWith('/')) {
    const bare = path.slice(0, -1);
    if (has(`${path}index.html`)) return serve(`${path}index.html`);
    if (has(`${bare}.html`)) return redirect(bare);
  } else if (path.endsWith('.html')) {
    const bare = path.slice(0, -'.html'.length);
    if (has(path)) return redirect(bare);
    if (has(`${bare}/index.html`)) return redirect(`${bare}/`);
  } else {
    if (has(`${path}.html`)) return serve(`${path}.html`);
    if (has(`${path}/index.html`)) return redirect(`${path}/`);
    if (has(path)) return serve(path);
  }
  return notFound(root, path);
}

function notFound(root, path) {
  for (let dir = path.replace(/\/[^/]*$/, ''); ; dir = dir.replace(/\/[^/]*$/, '')) {
    const file = join(root, dir, '404.html');
    if (isFile(file)) return { file, status: 404 };
    if (!dir) return { status: 404 };
  }
}

/** The `_headers` file: `[{ pattern, headers }]`, a path line then its indented `Name: value` lines; `*` is a splat. */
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

/** The headers Workers sends for `pathname`: every matching `_headers` rule over its defaults. */
export function headersFor(rules, pathname) {
  return Object.assign(
    { 'cache-control': DEFAULT_CACHE },
    ...rules.filter((r) => r.pattern.test(pathname)).map((r) => r.headers),
  );
}

/** The text types Cloudflare compresses; images and fonts are compressed already. */
const COMPRESSED = /^(text\/|application\/(json|xml)|image\/svg)/;

// brotli at a CDN's on-the-fly level, not Node's default 11 (~1 s for the largest chunk, per request)
const ENCODERS = {
  br: (body) => brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }),
  gzip: (body) => gzipSync(body),
};
/** Each file's compressed bytes by encoding, made once: the build never changes under a running server. */
const encoded = new Map();
const compressed = (file, encoding, body) => {
  const key = `${encoding} ${file}`;
  if (!encoded.has(key)) encoded.set(key, ENCODERS[encoding](body));
  return encoded.get(key);
};

/** How to encode a file of `type` for a request's Accept-Encoding: `'br'`, `'gzip'` or nothing. */
export function encodingFor(type, accept = '') {
  if (!COMPRESSED.test(type)) return undefined;
  const offered = accept.split(',').map((e) => e.split(';')[0].trim());
  return offered.includes('br') ? 'br' : offered.includes('gzip') ? 'gzip' : undefined;
}

/** The whole answer for a request: `{ status, headers, file }`, `file` absent for a redirect or a bare 404. */
export function responseFor(root, rules, pathname, search = '') {
  const { file, status, location } = resolveStatic(root, pathname);
  if (location) return { status, headers: { location: `${location}${search}` } };
  if (!file) return { status, headers: {} };
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  return { status, file, headers: { 'content-type': type, ...headersFor(rules, pathname) } };
}

/** A server of the folder `root`, not listening yet. */
export function staticServer(root, { compress = false } = {}) {
  const rules = isFile(join(root, '_headers')) ? parseHeaders(readFileSync(join(root, '_headers'), 'utf8')) : [];
  return createServer((req, res) => {
    const { pathname, search } = new URL(req.url, 'http://x');
    const { status, headers, file } = responseFor(root, rules, pathname, search);
    if (!file) return res.writeHead(status, headers).end();
    const { size, mtimeMs } = statSync(file);
    const etag = `"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`;
    if (status === 200 && req.headers['if-none-match'] === etag) return res.writeHead(304, { ...headers, etag }).end();
    const encoding = compress ? encodingFor(headers['content-type'], req.headers['accept-encoding']) : undefined;
    const body = readFileSync(file);
    res.writeHead(status, {
      ...headers,
      etag,
      vary: 'accept-encoding',
      ...(encoding && { 'content-encoding': encoding }),
    });
    if (req.method === 'HEAD') return res.end();
    res.end(encoding ? compressed(file, encoding, body) : body);
  });
}

if (import.meta.main) {
  const [root, port, flag] = process.argv.slice(2);
  staticServer(root, { compress: flag === '--compress' }).listen(Number(port), () =>
    console.log(`Serving ${root} on http://localhost:${port}`),
  );
}
