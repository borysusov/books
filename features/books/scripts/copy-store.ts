// Usage: node scripts/copy-store.ts <from> <to>   (each: a store folder, or `r2` for the buckets)
// Copies every file of one store into another as it is, e.g. the Owner's local store into R2, without
// cutting the Web copies again. Files already in <to> are overwritten; nothing is deleted.
import { openStore } from '../src/node.ts';

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error('usage: copy-store.ts <from> <to>');
const [src, dst] = [openStore(from), openStore(to)];
for (const part of ['publicStore', 'content'] as const) {
  // Web copies first, so a manifest never lands before the files it references
  const keys = await src[part].list();
  for (const key of keys) await dst[part].put(key, (await src[part].get(key))!);
  console.log(`${part}: ${keys.length} files copied`);
}
