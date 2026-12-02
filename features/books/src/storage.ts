import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** A key-value store of files: a local folder, or an R2 bucket in production (ADR-0003, `r2.ts`). Keys use `/`. */
export interface Storage {
  get(key: string): Promise<Buffer | null>;
  put(key: string, body: Buffer | string): Promise<void>;
  /** `key`'s content with its ETag, or null when it is missing. */
  getVersioned(key: string): Promise<{ body: Buffer; etag: string } | null>;
  /** Writes `key` only if it still has `etag` (null: only if it is missing); its new ETag, or 'conflict'. R2: `If-Match`. */
  putIfMatch(key: string, body: Buffer | string, etag: string | null): Promise<{ etag: string } | 'conflict'>;
  /** Removes `key`; a missing key is not an error. */
  delete(key: string): Promise<void>;
  /** Every key under `prefix` (default: all), sorted. */
  list(prefix?: string): Promise<string[]>;
}

/** A Storage on a local folder, for development and the seeding command. Not for production (Railway's disk is ephemeral). */
export function folderStorage(root: string): Storage {
  root = resolve(root);
  const path = (key: string) => {
    const p = resolve(root, key);
    if (!key || p === root || !p.startsWith(root + sep)) throw new Error(`bad storage key: ${key}`);
    return p;
  };
  const etagOf = (body: Buffer | string) => createHash('sha256').update(body).digest('hex').slice(0, 32);
  // ponytail: an in-process lock makes check-and-write atomic for one server; in production `r2.ts` uses R2's If-Match, which holds across servers
  let lock: Promise<unknown> = Promise.resolve();
  const store: Storage = {
    async get(key) {
      try {
        return await readFile(path(key));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    async put(key, body) {
      const p = path(key);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(p, body);
    },
    async getVersioned(key) {
      const body = await store.get(key);
      return body && { body, etag: etagOf(body) };
    },
    putIfMatch(key, body, etag) {
      const write = lock.then(async () => {
        if (((await store.getVersioned(key))?.etag ?? null) !== etag) return 'conflict' as const;
        await store.put(key, body);
        return { etag: etagOf(body) };
      });
      lock = write.catch(() => {});
      return write;
    },
    async delete(key) {
      await rm(path(key), { force: true });
    },
    async list(prefix = '') {
      let entries;
      try {
        entries = await readdir(root, { recursive: true, withFileTypes: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw e;
      }
      return entries
        .filter((e) => e.isFile())
        .map((e) => relative(root, join(e.parentPath, e.name)).split(sep).join('/'))
        .filter((k) => k.startsWith(prefix))
        .sort();
    },
  };
  return store;
}
