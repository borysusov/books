// Usage: node scripts/check-public.ts <store>   (<store>: a store folder, or `r2` for the buckets)
// Fails when the public store holds a file that the published manifest does not reference (ADR-0004).
import { openStore, unreferencedPublicFiles } from '../src/node.ts';

const [spec] = process.argv.slice(2);
if (!spec) throw new Error('usage: check-public.ts <store-dir | r2>');
const { content, publicStore } = openStore(spec);
const stray = await unreferencedPublicFiles(content, publicStore);
if (stray.length) {
  console.error(`public store holds files the published manifest does not reference:\n${stray.join('\n')}`);
  process.exit(1);
}
console.log('public store: every file is referenced by the published manifest');
