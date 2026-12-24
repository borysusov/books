import { afterEach, expect, it, vi } from 'vitest';
import { keepPicture, keptPicture } from '../src/core/pictures';

afterEach(() => vi.unstubAllGlobals());

const browser = (answer: () => Promise<unknown>) => {
  vi.stubGlobal(
    'Image',
    class {
      decode = () => Promise.resolve();
    },
  );
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:kept' }));
  const fetch = vi.fn(answer);
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

it('asks for a picture once and keeps it in memory', async () => {
  const fetch = browser(() => Promise.resolve({ ok: true, blob: () => Promise.resolve({}) }));
  void keepPicture('/a.webp');
  expect((await keepPicture('/a.webp'))!.src).toBe('blob:kept');
  expect(fetch).toHaveBeenCalledOnce();
});

it('one that failed is not kept: the next call asks again', async () => {
  const fetch = browser(() => Promise.resolve({ ok: false, status: 404 }));
  expect(await keepPicture('/b.webp')).toBeNull();
  expect(keptPicture('/b.webp')).toBeUndefined();
  await keepPicture('/b.webp');
  expect(fetch).toHaveBeenCalledTimes(2);
});
