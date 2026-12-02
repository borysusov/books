// Usage: node scripts/seed.ts <originals-dir> <store>   (<store>: a store folder, or `r2` for the buckets)
// Fills <store> from the Book folders in <originals-dir> (see `seed` in src/seed.ts).
import { seed } from '../src/node.ts';

const [originalsDir, storeDir] = process.argv.slice(2);
if (!originalsDir || !storeDir) throw new Error('usage: seed.ts <originals-dir> <store-dir>');
await seed(originalsDir, storeDir);
