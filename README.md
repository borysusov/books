# books

A small site presenting three illustrated children's books, with an Apple Books–style page-curl viewer. See `docs/plan.md` for the plan, `docs/adr/` for decisions, `GLOSSARY.md` for vocabulary and `AGENTS.md` for agent rules.

## Layout

A modular monolith (ADR-0001): a pnpm workspace orchestrated by Turborepo. Packages are used only through their public entry points; lint enforces it.

- `apps/site/`: the Next.js app, a thin shell over the packages. `/lab/viewer` is a dev-only playground.
- `features/*`: feature packages (books, editor, auth), added from phase 3.
- `packages/page-curl/`: the page-turn viewer. `@books/page-curl` is the framework-free core; `@books/page-curl/react` is the `PageCurl` client component.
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
