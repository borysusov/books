# Adding and publishing a Book

How the Owner imports a real Book and puts it on the live site. Real Books never enter this repo.

## Importing a real Book

Real Books never enter this repo. The Owner keeps them in a private folder outside it, laid out like the R2 buckets (`originals/`, `public/`, `content/`). Needs Poppler (`brew install poppler`). Use absolute paths: package scripts run inside `features/books`.

```bash
pnpm --filter @books/books run import /path/to/print.pdf ~/books-private/originals/<slug>
```

```bash
pnpm --filter @books/books exec node scripts/seed.ts ~/books-private/originals ~/books-private
```

Then set `BOOKS_STORE=/absolute/path/to/books-private` in `apps/site/.env.local` (see `.env.example`), and `pnpm dev` shows the real Books. e2e ignores it and always uses the placeholders.

Import runs once per Book (again only if the PDF changes). It renders only what the site shows, the Cover and the Preview Spreads (3 by default, so 7 Pages), at 600 dpi into `originals/<slug>/pages/`. It copies the PDF to `print.pdf` and writes a default `book.json` if there is none (edit it; a re-import keeps it and renders the Preview it asks for). Seed cuts the web copies from those Pages and never opens the PDF.

## Publishing to R2

The live site reads the R2 buckets (`BOOKS_STORE=r2`, docs/plan.md "Deploy"). The `R2_*` keys go in `apps/site/.env.local`, never in git. Copy the private folder's `content/` and `public/` up as they are (nothing is cut again), check that the public bucket holds only what the published manifest names, then redeploy:

```bash
node --env-file=apps/site/.env.local features/books/scripts/copy-store.ts ~/books-private r2
```

```bash
node --env-file=apps/site/.env.local features/books/scripts/check-public.ts r2
```

`seed.ts <originals> r2` also works, but cuts the Web copies anew from the Originals.

