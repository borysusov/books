# books

<p align="center">
  <img src="https://raw.githubusercontent.com/borysusov/books/pr-assets/readme/hero-2x.gif" alt="A placeholder Book opens from the Shelf, its Cover turns, then its Pages turn" width="720">
</p>

A presentation site for a small children's-book publisher: three illustrated Books, each opening in a page-curl reader like Apple Books.

## How it was made

Built with coding agents (Claude Code); the owner decides, reviews and merges. Each feature starts with a grill session, where an agent questions the owner until the design is settled. The answers go into [`docs/plan.md`](docs/plan.md), [ADRs](docs/adr/) for hard-to-reverse decisions and a [glossary](GLOSSARY.md) that people, agents and code share. Then the work is cut into small GitHub tickets. Each ticket gets a fresh agent and its own PR, built test-first, with acceptance-criteria evidence and screenshots. After each batch a [retro](docs/retros/) turns what went wrong into rule changes for the next sessions (most land in [`AGENTS.md`](AGENTS.md)). Some examples: briefs must name outputs already on disk, so work is not redone. A new e2e test runs several times before merge, because a flaky one slipped through once. A spec should ask what each piece of output is for before building it.

## Run it

Needs Node 24 and pnpm (`corepack enable` installs the pinned one).

```bash
pnpm install && pnpm dev
```

The site shows the Books from `BOOKS_STORE` in `apps/site/.env.local` (copy `.env.example`). Without it, run `pnpm --filter @books/books seed` once for placeholder Books (a copy of the committed `features/books/placeholder-store`; `pnpm --filter @books/books placeholders` regenerates that after a change to the placeholder Books or the image pipeline). Adding a real Book: [`docs/books.md`](docs/books.md).

In `pnpm dev`, `/en/edit` opens Edit mode as a placeholder Owner while `GOOGLE_CLIENT_ID` is unset; its account menu signs out. `SESSION_SECRET` and `OWNER_EMAILS` are optional in dev; a production build needs both. `CONTACT_EMAIL`, the address on the End card, is needed in dev too: without it a Book is an error, never an End card with no address (#503). `CONTACT_EMAIL=contact@example.com pnpm dev` is enough.

To judge speed or smoothness, use a production build: `pnpm build && pnpm start`. The dev server compiles each screen on first visit and runs React in debug mode, so it is slower than the live site. `pnpm frames` builds the site with placeholder Books, plays the Opening, the Cover Turn (a one-Page Book and a Spread Book), a Page Turn each way, Switches, also from the last Book to the first and back, and saves a strip of frames of each to `apps/site/screenshots/frames/`, labelled in ms from the click or key press.

MIT licence, see [`LICENSE`](LICENSE).
