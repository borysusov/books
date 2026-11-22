# books

A small site presenting three illustrated children's books, with an Apple Books–style page-curl viewer. See `docs/plan.md` for the plan and `AGENTS.md` for agent rules.

## Layout

- `poc/` — Vite + three.js page-curl prototype (phase 1).
- `packages/page-curl/` — the page-turn component (stub until phase 2).
- `apps/site/` — the Next.js site (stub until phase 2).

## Requirements

Node 24 (`nvm use`), pnpm 12.21.0 (pinned via `packageManager`; `corepack enable` or pnpm ≥ 10 picks it up).

## Commands

```bash
pnpm install --frozen-lockfile
pnpm -r lint
pnpm -r typecheck
pnpm -r test
```
