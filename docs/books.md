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

A store or a `book.json` from before #289 still has a Book-level `layout` field, which the site no longer reads: this same seed command drops it from both documents (the `book.json` files can keep it or lose it, seed ignores it). Run it once after #289 lands, before `pnpm dev` or `pnpm e2e:real` on the real store.

Then set `BOOKS_STORE=/absolute/path/to/books-private` in `apps/site/.env.local` (see `.env.example`), and `pnpm dev` shows the real Books. e2e ignores it and always uses the placeholders.

Import runs once per Book (again only if the PDF changes). It renders only what the site shows, the Cover and the Preview Spreads (3 by default, so 7 Pages), at 600 dpi into `originals/<slug>/pages/`. It copies the PDF to `print.pdf` and writes a default `book.json` if there is none (edit it; a re-import keeps it and renders the Preview it asks for). Seed cuts the web copies from those Pages and never opens the PDF.

## Shape twins for e2e

e2e runs on placeholder Books that take the real Books' shapes (#272), so a layout bug a real Book's shape causes shows in e2e too. `features/books/shapes.json` holds, per real Book in Shelf order, only numbers and flags: Preview length, Page count, Cover and Page size in px, which Site languages have a Translated title and a description (from `content/published.json`, where Edit mode saves them), the Paper tint. No title, slug, text or image. When a real Book is added or changes (a new import, a new `book.json`, a Translated title or description added or cleared in Edit mode), rerun the script, then regenerate the placeholder store, and commit both (read `shapes.json` in the diff first):

```bash
pnpm --filter @books/books shapes ~/books-private
```

```bash
pnpm --filter @books/books placeholders
```

Each placeholder takes the shape of the real Book at its place on the Shelf, Preview included.

## Publishing to R2

The live site reads the R2 buckets (`BOOKS_STORE=r2`, docs/plan.md "Deploy"). The `R2_*` keys go in `apps/site/.env.local`, never in git. Copy the private folder's `content/` and `public/` up as they are (nothing is cut again), check that the public bucket holds only what the published manifest names, then redeploy:

```bash
node --env-file=apps/site/.env.local features/books/scripts/copy-store.ts ~/books-private r2
```

```bash
node --env-file=apps/site/.env.local features/books/scripts/check-public.ts r2
```

`seed.ts <originals> r2` also works, but cuts the Web copies anew from the Originals.

