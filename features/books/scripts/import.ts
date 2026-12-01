// Usage: node scripts/import.ts <print.pdf> <book-dir>
// Turns a Print PDF into a Book folder of Originals (see `importPrintPdf` in src/import.ts). Needs Poppler.
import { importPrintPdf } from '../src/node.ts';

const [pdf, bookDir] = process.argv.slice(2);
if (!pdf || !bookDir) throw new Error('usage: import.ts <print.pdf> <book-dir>');
await importPrintPdf(pdf, bookDir);
