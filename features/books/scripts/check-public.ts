// Usage: node scripts/check-public.ts <store-dir>
// Fails when <store-dir>/public holds a file that <store-dir>/content/published.json does not reference (ADR-0004).
import { join } from 'node:path';
import { folderStorage, unreferencedPublicFiles } from '../src/node.ts';

const [storeDir] = process.argv.slice(2);
if (!storeDir) throw new Error('usage: check-public.ts <store-dir>');
const stray = await unreferencedPublicFiles(folderStorage(join(storeDir, 'content')), folderStorage(join(storeDir, 'public')));
if (stray.length) {
  console.error(`public store holds files the published manifest does not reference:\n${stray.join('\n')}`);
  process.exit(1);
}
console.log('public store: every file is referenced by the published manifest');
