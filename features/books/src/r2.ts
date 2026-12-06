import { AwsClient } from 'aws4fetch';
import { resolve } from 'node:path';
import { folderStorage, type Storage } from './storage.ts';

type R2Credentials = { accountId: string; accessKeyId: string; secretAccessKey: string };

const TYPES: Record<string, string> = { avif: 'image/avif', webp: 'image/webp', json: 'application/json' };
const unescapeXml = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e]!);

/** A Storage on an R2 bucket, over its S3 API (docs/plan.md, "Deploy"). `cacheControl` goes on every object it puts. */
export function r2Storage(
  bucket: string,
  creds: R2Credentials,
  { cacheControl }: { cacheControl?: string } = {},
): Storage {
  const aws = new AwsClient({
    accessKeyId: creds.accessKeyId,
    secretAccessKey: creds.secretAccessKey,
    service: 's3',
    region: 'auto',
  });
  const base = `https://${creds.accountId}.r2.cloudflarestorage.com/${bucket}`;
  // `..` would climb out of the bucket once fetch normalises the URL, e.g. from the public route into books-private
  const url = (key: string) => {
    const parts = key.split('/');
    if (parts.some((p) => p === '' || p === '.' || p === '..')) throw new Error(`bad storage key: ${key}`);
    return `${base}/${parts.map(encodeURIComponent).join('/')}`;
  };
  const send = async (
    method: string,
    target: string,
    init: { body?: Buffer | string; headers?: Record<string, string> } = {},
    ok: number[] = [],
  ) => {
    const body = Buffer.isBuffer(init.body) ? new Uint8Array(init.body) : init.body;
    const res = await aws.fetch(target, { method, body, headers: init.headers });
    if (!res.ok && !ok.includes(res.status))
      throw new Error(`R2 ${method} ${target}: ${res.status} ${await res.text()}`);
    return res;
  };
  const putHeaders = (key: string, extra: Record<string, string> = {}) => ({
    'content-type': TYPES[key.split('.').pop()!] ?? 'application/octet-stream',
    ...(cacheControl && { 'cache-control': cacheControl }),
    ...extra,
  });

  const store: Storage = {
    async get(key) {
      return (await store.getVersioned(key))?.body ?? null;
    },
    async getVersioned(key) {
      const res = await send('GET', url(key), {}, [404]);
      if (res.status === 404) return null;
      return { body: Buffer.from(await res.arrayBuffer()), etag: res.headers.get('etag')! };
    },
    async put(key, body) {
      await send('PUT', url(key), { body, headers: putHeaders(key) });
    },
    async putIfMatch(key, body, etag) {
      const condition: Record<string, string> = etag === null ? { 'if-none-match': '*' } : { 'if-match': etag };
      const res = await send('PUT', url(key), { body, headers: putHeaders(key, condition) }, [412]);
      return res.status === 412 ? 'conflict' : { etag: res.headers.get('etag')! };
    },
    async delete(key) {
      await send('DELETE', url(key), {}, [404]);
    },
    async list(prefix = '') {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const q = new URLSearchParams({ 'list-type': '2', prefix, ...(token && { 'continuation-token': token }) });
        const xml = await (await send('GET', `${base}?${q}`)).text();
        for (const [, k] of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) keys.push(unescapeXml(k!));
        const next = /<IsTruncated>true<\/IsTruncated>/.test(xml) && /<NextContinuationToken>([^<]*)</.exec(xml)?.[1];
        token = next ? unescapeXml(next) : undefined;
      } while (token);
      return keys.sort();
    },
  };
  return store;
}

/**
 * The content store (`published.json`, `draft.json`) and the public store (Web copies) named by `spec`, the value of
 * `BOOKS_STORE`: `r2` = the buckets `books-private` and `books-public` (credentials from `R2_*`); anything else = a
 * local folder holding `content/` and `public/`.
 */
export function openStore(spec: string): { content: Storage; publicStore: Storage } {
  if (spec !== 'r2')
    return { content: folderStorage(resolve(spec, 'content')), publicStore: folderStorage(resolve(spec, 'public')) };
  const env = (name: string) => process.env[name] || fail(`BOOKS_STORE=r2 needs ${name}`);
  const creds = {
    accountId: env('R2_ACCOUNT_ID'),
    accessKeyId: env('R2_ACCESS_KEY_ID'),
    secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
  };
  return {
    content: r2Storage('books-private', creds),
    // Web copies are named by content hash, so a copy at a URL never changes (docs/plan.md, "Image pipeline")
    publicStore: r2Storage('books-public', creds, { cacheControl: 'public, max-age=31536000, immutable' }),
  };
}

const fail = (message: string): never => {
  throw new Error(message);
};
