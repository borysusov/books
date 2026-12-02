# Retro: the owner's manual tests and the top-priority wave (#185, #189, #191, #192, #194, #199, #200, #201, #202, #198)

## What went wrong (largest first)

1. **Fixed bugs came back, and the checks missed what the owner sees.** The bent strip at the end of a Turn (#159) returned after #154 made the Cover 3% larger, because the turn logic still treated the Cover as a Page and nobody re-ran #159's check. The Switch settle and the language blink passed e2e but failed in the owner's browser: e2e runs a software renderer and asserts states, not how a motion looks. Sessions built their own frame captures (#187, #189) each time.
2. **Questions to the owner were written for engineers.** #188 offered two ways to polish the still image shown during a language switch; the owner rejected the design behind it, and the fix became "a language switch navigates nowhere" (#191). #198's A/B/C question about the Cover's outline did not land either.
3. **"Ready to merge" without a last CI check.** Auto-fix wakes a session only on a failure. During the Actions outage #200 got a `merged-without-ci` label that stayed after CI passed, and the coordinating session re-checked CI by hand before every merge.
4. **PR numbers differ from ticket numbers** (#196 → PR #202, #190 → PR #201), so "merge #N" was ambiguous.
5. **A grill decision missed the real numbers.** "The Cover fills the board outline" was written without measuring the real Covers, which are ~2% wider than that outline; #198 had to come back to it.
6. **Speed judged on the dev server.** The owner tested speed on `pnpm dev`, which compiles on demand and never prefetches; `pnpm start` did not exist at the root. Fixed in #194 and the README.

## What went right

- The owner's dictation became numbered items in the glossary's terms, then one grill and one `/to-tickets` run, then one session per ticket in parallel.
- #196 was fixed from the owner's own recorded trackpad flicks, turned into unit tests that fail on `main`.
- #191 removed a whole class of blinks by not navigating, instead of polishing the frame during the navigation.

## Changes

- `AGENTS.md` "Questions": a question starts with what the Visitor sees, shows each option as a screenshot, and puts the option that removes the cause first.
- `AGENTS.md` "Pull requests": the PR title ends in ` (#<n>)`; "ready to merge" only after `gh pr checks <n> --watch --fail-fast` is green on the head SHA.
- `docs/plan.md` "Design": size, shape and colour decisions are checked against the real Books first.
- Ticket (next `/to-tickets`): `pnpm frames`, a production build that plays the Opening, Cover Turn, Page Turn, Switch and both end bounces and saves a frame strip of each; visible-change PRs attach the strips.
- #193 (e2e audit) also looks at the slow drag tests (one went 23 s → 50 s on CI).
