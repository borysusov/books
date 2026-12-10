import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

const site = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const shelf = resolve(site, 'src/widgets/Shelf.tsx');

test('the Shelf imports nothing from the Book page’s folder (lint)', { timeout: 120_000 }, async () => {
  const eslint = new ESLint({ cwd: site });
  const restricted = (results: ESLint.LintResult[]) =>
    results.flatMap((r) => r.messages).filter((m) => m.ruleId === 'no-restricted-imports');

  // the lint rule stops the Shelf from reaching into the Book page's folder
  const probe = await eslint.lintText(
    "import { remembered } from '../app/[locale]/books/[slug]/BookViewer';\nexport const x = remembered;\n",
    { filePath: shelf },
  );
  expect(restricted(probe).length).toBeGreaterThan(0);

  // and the Shelf as it is passes it
  const real = await eslint.lintText(readFileSync(shelf, 'utf8'), { filePath: shelf });
  expect(restricted(real)).toEqual([]);
  expect(readFileSync(shelf, 'utf8')).not.toMatch(/books\/\[slug\]/);
});
