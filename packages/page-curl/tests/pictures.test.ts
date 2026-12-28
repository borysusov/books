import { afterEach, expect, it, vi } from 'vitest';
import { keepPicture } from '../src/core/pictures';

afterEach(() => vi.unstubAllGlobals());

const picture = { size: 1 };
const network = (...answers: boolean[]) => {
  const fetch = vi.fn(async () => ({ ok: answers.shift(), status: 404, blob: async () => picture }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

it('asks for a picture once and keeps it in memory', async () => {
  const fetch = network(true);
  void keepPicture('/a.webp');
  expect(await keepPicture('/a.webp')).toBe(picture);
  expect(fetch).toHaveBeenCalledOnce();
});

it('one that failed is asked for once more, past the browser’s memory, which may keep a "not found" for a year (#453)', async () => {
  const fetch = network(false, true);
  expect(await keepPicture('/b.webp', 'high')).toBe(picture);
  expect(fetch.mock.calls).toEqual([
    ['/b.webp', { priority: 'high' }],
    ['/b.webp', { cache: 'reload' }],
  ]);
});

it('one that failed twice is not kept: the next call asks again', async () => {
  const fetch = network(false, false, true);
  expect(await keepPicture('/c.webp')).toBeNull();
  expect(await keepPicture('/c.webp')).toBe(picture);
  expect(fetch).toHaveBeenCalledTimes(3);
});
