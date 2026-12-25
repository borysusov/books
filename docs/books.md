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

Import runs once per Book (again only if the PDF changes). It renders only what the site shows, at 600 dpi: the Cover and the Preview Spreads (5 by default, so 11 Pages) into `originals/<slug>/pages/`, the Pastedown into `originals/<slug>/pastedown.png` (#424) and the Back cover, the PDF's last page whole, into `originals/<slug>/back-cover.png` (#425). A Book imported before them needs one more import; until then its End card is plain and it does not close at the end, and the seed says so. It copies the PDF to `print.pdf` and writes a default `book.json` if there is none (edit it; a re-import keeps it and renders the Preview it asks for). Seed cuts the web copies from those files and never opens the PDF.

## The Pages' texts for a screen reader

A screen reader reads each open Page's picture description, then its printed words (#438). Both live in `texts` in the Book's `book.json`, never in this repo, by picture: `cover`, `p1` (the first Page after the Cover), `p2`, … and `back-cover`.

```json
"texts": {
  "p1": {
    "alt": { "ru": "…", "be": "…", "pl": "…", "en": "A little fox rows a boat across a dark lake." },
    "words": "The words as printed, in the Book language; leave it out where there are none"
  }
}
```

A picture across both Pages is described on the left one; the right one's description says "The picture continues". Where a description is missing in a Site language, the seed names the Page in a warning and goes on. To correct a text, edit it in `book.json`, seed again (above) and make a Release.

## Shape twins for e2e

e2e runs on placeholder Books that take the real Books' shapes (#272), so a layout bug a real Book's shape causes shows in e2e too. `features/books/shapes.json` holds, per real Book in Shelf order, only numbers and flags: Preview length, Page count, Cover, Back cover and Page size in px, which Site languages have a Translated title and a description (from `content/published.json`, where Edit mode saves them), the Paper tint. No title, slug, text or image. When a real Book is added or changes (a new import, a new `book.json`, a Translated title or description added or cleared in Edit mode), rerun the script, then regenerate the placeholder store, and commit both (read `shapes.json` in the diff first):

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

