# AGENTS.md

Instructions for coding agents working in this repository. The plan, decisions and versions are in `docs/plan.md`; decisions that are hard to reverse in `docs/adr/`; vocabulary in `GLOSSARY.md`; retro notes in `docs/retros/<date>-<topic>.md`, written there from the first note.

## Pitfalls

Before changing any of these, read "Pitfalls for the coding agent" in `docs/plan.md`: Next.js routing, proxy, caching, images, Server Actions or Route Handlers; dependency versions (TypeScript, Tailwind, npm tags); three.js or the page-curl viewer; browser specifics (Safari, Strict Mode); Railway or R2.

## Choosing a tool

Before you recommend or adopt a service, library, CLI, approach or pattern, check its current official docs and changelog: is it deprecated, replaced, or no longer the vendor's recommended way for new projects? Never decide from memory which tool is current. Say what you checked, with links and the date, in the recommendation, the ticket or the PR. Example: Cloudflare's `cf` CLI became its default for new projects in December 2026, replacing the older one.

## UI components

Every UI building block (dropdown, dialog, sheet, popover, button, tooltip, …) comes from `packages/ui` and is imported as `@books/ui` (ADR-0006). If one is missing, add it there with the shadcn CLI (`pnpm dlx shadcn@<pinned version> add <component> -c packages/ui`, version in `docs/plan.md`; `packages/ui/components.json` sends it to `src/components/`), export it from `src/index.ts`, then restyle it to the Design decisions in the plan. Never hand-roll one inside a feature or the app.

## Local servers

The owner's Mac has 16 GB: run one production server at a time, and stop it when its step is done.

`pnpm e2e`, `pnpm e2e:real`, `pnpm e2e:release` (the specs on the static release build, #365), `pnpm e2e:keep`, `pnpm e2e:before-release` and `pnpm frames` choose their own port per worktree (from the checkout's path; the main checkout keeps 3100 and 3200), so worktrees never share a server. Don't pick a port by hand with `E2E_PORT`, except when two worktrees' ports collide: a run whose port is held by another checkout's server stops and names it, and then `E2E_PORT=<free port>` is the way out. `pnpm e2e:stop` leaves another checkout's server alone. To stop a leftover e2e server, run `pnpm e2e:stop`: it stops only this worktree's. Never kill servers with `lsof … | xargs kill` or `pkill`.

## Browser tests

Each has one group in its title (ADR-0009, "What runs when"): `@keep` (20, on every change, on CI), `@release`, `@unit` or `@film` (before a Release), `@screenshots` (by hand). Add a new one only after a real bug that no unit test can catch, and mark it `@release`.

- `pnpm e2e:keep`: the 20, on the release build.
- `pnpm --filter @books/site e2e:edit`: Edit mode and sign-in, on the server build. CI runs it when their code changes.
- `pnpm e2e:before-release`: all the others, failures only. Run it before every `pnpm release`; an urgent hotfix may go out first and run it right afterwards.

## Film check

`pnpm film:check` films every Book opening and closing in Safari in the iOS Simulator, on the real Books, and reports flashes and the site's pink beside an open Page (ADR-0009, "What the film check finds", also for what it misses: every other motion and screen). Run it before a PR that changes what a phone shows as a Book opens or closes, and before every `pnpm release`; an urgent hotfix may go out first. `pnpm film:check <commit>` films another version, `--runs 3` films each Book three times. It takes about 3 minutes, on the Mac only, with nothing else building.

Look at the frames it saves (it prints the private folder) before you call something a flash or harmless. They show the real Books: only its printed lines go in a PR.

## Vitals check

`pnpm vitals:check` measures how fast the live site loads and whether it jumps while it does: the home screen and Book 1, at phone and desktop size, beside Google's limits (ADR-0009, "What the vitals check measures", also for what it misses). Run it after every `pnpm release`, with nothing else building, and tell the Owner the numbers; for a Book go by its picture, not its LCP. It takes about a minute. It only loads pages, and its output can go in a PR.

## Privacy

This repository and its issues are public. Never put personal information about the people behind the project, or anything from the real Books (titles, authors, text, illustrations, scans), into code, tests, fixtures, docs, commit messages, issues or PRs. Use placeholders; real content lives only in R2. The same goes for the Owner's personal details: where they live, ID documents, payment and account details, and step-by-step setup of their own accounts (registrar, Google, Cloudflare, Railway); those stay in the private folder outside the repo (`~/books-private`). Naming the domain, the host and the services is fine.

A pre-push hook (`.githooks/pre-push`, installed by `pnpm install`) blocks a push whose commits contain a term from the private denylist `~/books-private/denylist.txt`, one term per line. The list never enters the repo; without it the hook passes.

## Pull requests

Every ticket ships as its own PR, and the owner reviews and merges it. Only docs from grill sessions go to `main` directly. This replaces `/implement`'s "commit to the current branch" and `/implement-spec`'s single integration branch.

1. Claim the ticket first. If the issue already has an assignee, or a `ticket/<n>-*` branch exists on `origin`, another session owns it: stop and tell the owner. Otherwise `gh issue edit <n> --add-assignee @me`, then branch from an up-to-date `main`: `ticket/<n>-<slug>`. Before you restructure a file, list the open PRs that touch it (`gh pr list`, then `gh pr view <n> --json files`) and leave a "restructuring <file>" note in the shared session notes; when one of those PRs lands, rebase onto `main` at once (step 6).
2. Pictures before code: a ticket that changes how something looks starts with pictures of it on the real Books, phone and desktop, sent to the owner through the starting session (in chat when there is none). Build only the approved one. Exempt: a repair that restores a look the owner has already approved.
   Build as `/implement` says (`tdd`, then `code-review` against `CODING_STANDARDS.md`), commit, push. Before pushing, run `pnpm check` at the repo root: the one command for lint, typecheck, test and the Prettier format check. It builds the site too, as the site's typecheck needs the build. While building, run only the tests of what changed: `pnpm e2e:keep`, and `pnpm e2e:real`, `pnpm frames:check` and `pnpm film:check` where step 4 asks for them, run once before the PR, and again only after a change that can affect their result. `pnpm format` fixes formatting with the pinned Prettier; never run `npx prettier`, which fetches the latest version. Tests follow ADR-0009: each acceptance criterion's tag (`[unit]`, `[e2e]`, `[e2e:real]`, `[frames:check]`, `[film:check]`, `[vitals:check]`, `[strip]`, `[by hand]`) names its seam, and the spec's grill already confirmed it with the owner, which stands in for `tdd`'s "confirm seams with the user". A criterion without a tag, or one that needs a seam other than its tag or a new script or tool, is a question (see "Questions").
3. `gh pr create` with the ticket's title followed by ` (#<n>)`, as PR numbers differ from ticket numbers. The body starts with `Closes #<n>` and follows the `pr` skill: Summary, Evidence, Merge Danger. A PR body asks nothing: questions are settled before it (see "Questions" below). If you decided something the ticket, the plan and the ADRs left open, a **Decisions I made without you** section comes right after `Closes #<n>`, one line per decision with the option you took. Never post it as a PR comment: `gh` is signed in as the owner, so a comment shows under their name and notifies no one. Right after the PR is open, turn on Auto-fix for it (`mcp__ccd_pr__set_monitor` with `auto_fix: true`), so this session handles its CI failures, merge conflicts and review comments.
4. Evidence starts with a table of every acceptance criterion in the ticket and the test that covers it (file and test name), or "not covered" with the reason. Then, for a visible change, before and after screenshots at phone (390×844) and desktop (1280×800) size (the e2e screenshot tests save them to `apps/site/screenshots/`, which Playwright keeps between runs; take the "before" ones in a `main` worktree and copy them out before removing it). For a change to a motion (the Opening, a Turn, a Switch, a bounce), also the frame strips before and after: `pnpm frames` at the repo root saves one per motion to `apps/site/screenshots/frames/`, from a production build; otherwise the failing and passing test runs. A change to what runs during a motion (`packages/page-curl`, the Book viewer, the Switch and its cube, the Opening, anything loaded during one) also shows `pnpm frames:check` from the real Books (the Opening, on a first visit too, a Page Turn and the Switch, this branch against `main`, both as the release build Visitors get, numbers only, run with nothing else building); a change to a motion or the layout shows the result of `pnpm e2e:real` (every e2e spec on the real Books under placeholder names); a change to what a phone shows as a Book opens or closes shows the lines of `pnpm film:check`. A regression by ADR-0009's thresholds goes to the starting session before the PR. All three read `BOOKS_STORE` and print nothing from the real Books, so their output can go in the PR. Before a PR with a visible change opens, the session itself looks at the real Books on a production build, at 390×844 and 1280×800 or larger, on the Pages the change touches, with their edges enlarged, and says in Evidence what it looked at. Whoever looks at a screen says whether it looks good, not only that nothing is broken, and names whatever looks wrong, also outside the ticket (that part to the starting session, before the PR). Pictures of the real Books stay in a private folder, never in the repo, `pr-assets`, an issue or a PR. Placeholder screenshots go on the `pr-assets` branch, never on `main`: `git worktree add /tmp/pr-assets-<n> origin/pr-assets`, add PNGs under `<n>/`, commit, `git push origin HEAD:pr-assets`, remove the worktree, then embed `https://raw.githubusercontent.com/borysusov/books/pr-assets/<n>/<file>.png`. Placeholder content only (see Privacy).
5. When the owner asks for a change on an open PR, the body keeps its history: never replace its Evidence or screenshots. Append an **Update <k>** section at the end: what the owner asked, what changed, the tests for it, and new before and after screenshots under `<n>/update-<k>/` on `pr-assets` (before = the PR as it was, after = with the change). Not a PR comment (step 3).
6. To bring a PR branch up to date with `main`, rebase it onto `origin/main` and `git push --force-with-lease`, also when an Auto-fix message asks for a merge. Never merge `main` into a PR branch: PRs land with "Rebase and merge", which drops merge commits and replays the original commits, so a conflict resolved in a merge commit comes back.
7. Report "ready to merge" (PR number and head SHA) to the session that started you, or to the owner when none did, only after `gh pr checks <n> --watch --fail-fast`, run in the background, exits green on that SHA. Auto-fix wakes a session on failures only, never on a pass.
   Only the starting session tells the owner a PR is ready to merge; a chat that checks another session's work sends its result to that session's starting session. A status says which of the owner's requests are not started, not only which tickets are done.
8. Never merge your own PR.

A ticket session works only on its ticket. Anything else it finds (a flaky test, a refactor, a follow-up) goes to the owner as a question; the owner decides whether it becomes a ticket or a session.

### Questions

The owner reads chat, not PR bodies, so a question goes where it gets an answer, before the PR is opened:

- **The answer changes the code** (which behaviour, which approach): send one short message to the session that started you, or ask the owner in chat if none did, and wait for the answer. Write it for the owner, not an engineer: start with what the Visitor sees, show each option as a screenshot, and put first the option that removes the cause over one that hides it.
- **A performance option** is measured before it is built or offered, and its question shows the numbers.
- **Anything else** (a follow-up, a wording choice, an "is this fine?"): decide by `docs/plan.md` and the ADRs, carry on, and list the decision under "Decisions I made without you" (step 3). A follow-up also goes to the starting session or the owner in chat, never only into the PR.
- A session that starts ticket sessions passes their questions on to the owner in chat as they arrive, and its briefs point here instead of inventing their own rule.

End every issue, PR and comment body an agent writes with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`; commits carry the `Co-Authored-By` line.

## Agent skills

The owner types some of Matt Pocock's skills as commands, and they never appear in an agent's skill list: `/grill-with-docs`, `/to-spec`, `/to-tickets`, `/implement`, `/implement-spec`, `/triage`, `/retro`. When one fits, suggest the owner types it. In `/to-spec`, Testing Decisions name the seams from ADR-0009 and ask the owner to confirm them; in `/to-tickets`, each acceptance criterion ends with its seam tag.

### Issue tracker

Issues live in this repo's GitHub Issues, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
