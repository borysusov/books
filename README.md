# books

A small site presenting three illustrated children's books, with an Apple Books–style page-curl viewer. See `docs/plan.md` for the plan, `docs/adr/` for decisions, `GLOSSARY.md` for vocabulary and `AGENTS.md` for agent rules.

## How this is built

Built with coding agents (Claude Code), with the human deciding and the agents implementing:

1. **Grill session.** The agent interviews the owner until every design decision is settled. Outcomes go to `GLOSSARY.md` (one shared vocabulary for people, agents and code) and `docs/adr/` (decisions that are hard to reverse).
2. **Plan and phases.** `docs/plan.md` holds the pinned versions, the pitfalls and the phases with their acceptance checks. `AGENTS.md` carries the pitfalls into every session.
3. **Spec and tickets.** Each phase becomes a spec and small vertical-slice tickets in GitHub Issues, each sized for one fresh agent context and declaring what blocks it.
4. **One fresh agent per ticket, one PR per ticket.** It works test-first, runs a code review against the spec and the repo's standards, then opens a PR with before/after evidence and a merge-danger call. The owner reviews and merges.
5. **Machine-checked boundaries.** Lint forbids reaching into another package's internals; CI runs lint, typecheck, tests and the build on every push.

Commits written with an agent carry a `Co-Authored-By` line.

## Layout

A modular monolith (ADR-0001): a pnpm workspace orchestrated by Turborepo. Packages are used only through their public entry points; lint enforces it.

- `apps/site/`: the Next.js app, a thin shell over the packages. `/lab/viewer` is a dev-only playground.
- `features/*`: feature packages (books, editor, auth), added from phase 3.
- `packages/page-curl/`: the page-turn viewer, a separate package inside this repo (not published to npm). `@books/page-curl` is the framework-free core; `@books/page-curl/react` is the `PageCurl` client component.
- `poc/`: the Vite playground with the tuning panel and comparison tools.

## Requirements

Node 24 (`nvm use`), pnpm 12.21.0 (pinned via `packageManager`; `corepack enable` or pnpm ≥ 10 picks it up).

## Commands

```bash
pnpm install --frozen-lockfile
pnpm turbo run lint typecheck test
pnpm build
```

```bash
pnpm --filter @books/poc dev
```

```bash
pnpm --filter @books/site dev
```

## Importing a real Book

Real Books never enter this repo. The Owner keeps them in a private folder outside it, laid out like the R2 buckets (`originals/`, `public/`, `content/`). Needs Poppler (`brew install poppler`). Use absolute paths: package scripts run inside `features/books`.

```bash
pnpm --filter @books/books run import /path/to/print.pdf ~/books-private/originals/<slug>
```

```bash
pnpm --filter @books/books exec node scripts/seed.ts ~/books-private/originals ~/books-private
```

Then set `BOOKS_STORE=/absolute/path/to/books-private` in `apps/site/.env.local` (see `.env.example`), and `pnpm --filter @books/site dev` shows the real Books. e2e ignores it and always uses the placeholders.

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

## Licence

MIT, see `LICENSE`.
