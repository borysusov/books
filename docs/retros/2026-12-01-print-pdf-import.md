# Retro: importing Books from Print PDFs (spec #39, #40, #41/PR #44, #42)

## What went wrong (largest first)

1. **Work was redone because a handoff lost facts.** The grill session had already made a one-off extraction of the real Books into a private folder. The brief for #41 named neither the folder nor the existing output. So #41 rendered everything again into a second private folder, and the owner had two copies. The private store is now set in the git-ignored `apps/site/.env.local` (`BOOKS_STORE`, #57). That is the one place to look.
2. **Nobody asked what the full output was for.** The grill covered bleed, Spreads, colour, renderer, resolution, folder layout and naming, but never asked "what will you use all the Pages and the Illustrations for?". The spec asked for every Page, the Back cover and separate Illustration files. In #44 the owner cut it to what the site shows: the Cover and the Preview Spreads (`previewCount` 3, so 7 Pages). #42 (Illustrations) closed as not planned, and spec #39 was left describing the old scope.
3. **A ticket session started work outside its ticket.** The #40 session started a session for a flaky e2e. That grew into stress-test tickets (#47, #56) the owner did not want. The #41 brief said "ask me before starting sessions", and #41 did. `AGENTS.md` now says it for every ticket session.
4. **Owner-typed skills were invisible.** `/grill-with-docs`, `/to-spec`, `/to-tickets` and `/retro` are not in an agent's skill list. An agent tried to call one, and later said `/retro` did not exist. `AGENTS.md` now names them.
5. **A test was slow only on CI.** A Poppler-backed test passed locally but exceeded Vitest's 5 s default on GitHub's runner. #44 gave the slow importer tests a 60 s timeout.

## What went right

- Rendering and looking at the real files before the grill confirmed the facts: the cover bleed, unreliable page boxes, no colour profile, a wide coloured strip. The spec rests on those facts, not guesses.
- Looking at the output caught the raw CMYK JPEGs. Lifted out of the PDF, they display as negatives, so Illustrations go through Poppler's PNG export.
- No real Book content reached the repo, issues or PRs. The test Print PDF is generated at test time.

## Changes

- `AGENTS.md`: a ticket session works only on its ticket; owner-typed skills are listed.
- Spec #39 closed, with a comment giving the real scope.
- Agent memory (outside the repo): a session brief lists what already exists on disk; ask what each big piece of a spec is for.
