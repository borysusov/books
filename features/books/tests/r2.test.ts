import { afterEach, describe, expect, it, vi } from 'vitest';
import { openStore, r2Storage } from '../src/node.ts';

// R2's S3 API, faked at `fetch`: each test answers the requests it expects and checks what was sent.
const creds = { accountId: 'acc', accessKeyId: 'key', secretAccessKey: 'secret' };
const base = 'https://acc.r2.cloudflarestorage.com/bucket';
const sent: Request[] = [];
const answer = (...responses: Response[]) =>
  vi.stubGlobal(
    'fetch',
    async (req: Request) => (sent.push(req), responses.shift() ?? new Response(null, { status: 500 })),
  );

afterEach(() => {
  vi.unstubAllGlobals();
  sent.length = 0;
});

describe('an R2 bucket as a Storage', () => {
  it('puts a Web copy with its type and the cache header, signed', async () => {
    answer(new Response(null, { status: 200 }));
    await r2Storage('bucket', creds, { cacheControl: 'public, max-age=31536000, immutable' }).put(
      'books/a/1-1024.avif',
      Buffer.from('x'),
    );
    const [req] = sent;
    expect(req!.method).toBe('PUT');
    expect(req!.url).toBe(`${base}/books/a/1-1024.avif`);
    expect(req!.headers.get('content-type')).toBe('image/avif');
    expect(req!.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(req!.headers.get('authorization')).toMatch(/^AWS4-HMAC-SHA256 /);
  });

  it('reads a missing key as null and a present one with its ETag', async () => {
    answer(new Response(null, { status: 404 }), new Response('{}', { headers: { etag: '"e1"' } }));
    const store = r2Storage('bucket', creds);
    expect(await store.get('draft.json')).toBeNull();
    expect(await store.getVersioned('draft.json')).toEqual({ body: Buffer.from('{}'), etag: '"e1"' });
  });

  it('writes conditionally: only-if-missing, then If-Match, and a 412 is a conflict', async () => {
    answer(new Response(null, { headers: { etag: '"e1"' } }), new Response(null, { status: 412 }));
    const store = r2Storage('bucket', creds);
    expect(await store.putIfMatch('draft.json', '{}', null)).toEqual({ etag: '"e1"' });
    expect(sent[0]!.headers.get('if-none-match')).toBe('*');
    expect(await store.putIfMatch('draft.json', '{}', '"old"')).toBe('conflict');
    expect(sent[1]!.headers.get('if-match')).toBe('"old"');
  });

  it('lists every page of keys under a prefix, sorted', async () => {
    const page = (keys: string[], next?: string) =>
      new Response(
        `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}` +
          (next
            ? `<IsTruncated>true</IsTruncated><NextContinuationToken>${next}</NextContinuationToken>`
            : '<IsTruncated>false</IsTruncated>') +
          '</ListBucketResult>',
      );
    answer(page(['books/b/2.webp'], 't&amp;1'), page(['books/a/1&amp;.webp']));
    expect(await r2Storage('bucket', creds).list('books/')).toEqual(['books/a/1&.webp', 'books/b/2.webp']);
    expect(new URL(sent[0]!.url).searchParams.get('prefix')).toBe('books/');
    expect(new URL(sent[1]!.url).searchParams.get('continuation-token')).toBe('t&1');
  });

  it('refuses a key that would leave the bucket', async () => {
    answer();
    await expect(r2Storage('bucket', creds).get('books/../../books-private/published.json')).rejects.toThrow(
      /bad storage key/,
    );
    expect(sent).toEqual([]);
  });

  it('fails loudly on any other error', async () => {
    answer(new Response('denied', { status: 403 }));
    await expect(r2Storage('bucket', creds).get('published.json')).rejects.toThrow(/403/);
  });
});

describe('openStore', () => {
  it('needs the R2 credentials for `r2`', () => {
    vi.stubEnv('R2_ACCOUNT_ID', '');
    expect(() => openStore('r2')).toThrow(/R2_ACCOUNT_ID/);
    vi.unstubAllEnvs();
  });
});
