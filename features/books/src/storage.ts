import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';

/** A key-value store of files: a local folder now, an R2 bucket later (ADR-0003). Keys use `/`. */
export interface Storage {
  get(key: string): Promise<Buffer | null>;
  put(key: string, body: Buffer | string): Promise<void>;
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
  return {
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
}
