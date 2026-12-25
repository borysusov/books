# Motion is judged on a real GPU; CI checks settled states and order

Most bugs found by hand are motion or visual bugs (27 of the first 29). Yet the CI timing checks caught none of them, and they caused most red runs: CI's software WebGL draws a frame or two a second, so a duration measured there says nothing about what a Visitor sees, even with a 25× allowance. So each kind of check runs where it can tell something. CI e2e checks what a Visitor or Owner does and sees in settled states, and the order of a motion, but never a duration. Smoothness is measured on the Owner's Mac GPU, on the real Books, against `main`. How a motion looks is judged by the Owner's eye on a frame strip. Test runs stay short: this is a three-Book site.

## The seams

These seven, no others; a new seam or test tool changes this ADR first.

| Seam | Where | Catches | Misses |
|---|---|---|---|
| Vitest units: curl maths, gestures, seed and import, the store, Edit mode saves | CI | logic, in seconds | anything on screen |
| Playwright e2e on the placeholder Books | CI | what a Visitor or Owner does and sees in settled states; that a motion happens, in order, and ends where it should | smoothness, timing, the real Books' shapes |
| `pnpm e2e:real`: the same specs on the real Books | the Owner's Mac | the real Books' shapes and sizes | smoothness |
| `pnpm frames:check`: this branch against `main` | the Owner's Mac GPU, real Books | dropped frames; a Book that moves after a Switch settles | how a motion looks |
| `pnpm frames` strip, before and after | the PR, the Owner's eye | how a motion looks | what nobody looks at |
| The session's own look at the real Books, on a production build | the Owner's Mac, before the PR | a flaw on the screen that no test asks about: a line at a Page's edge, a Cover cut short (#410, #411) | motion, Safari, iPhone |
| The Owner's hand-test waves | a real Mac and iPhone | feel, Safari, iPhone | nothing it covers; it is the last word |

## Rules

- **No durations on CI.** An e2e test asserts no time bound (no ms, no `frameBudget`). For a motion it asserts that it happens, the order of its steps, and the settled state at the end.
- **The axe check (#436)** is part of the e2e seam: `accessibility.e2e.ts` runs axe's WCAG 2.2 A and AA rules on the home screen, Book info, language menu, Book screen and End card, settled, at phone and desktop size. What it is told to ignore stands in that file with its reason, and with the ticket that will fix it.
- **No pixel comparison during a motion, and no saved reference images** (spec #2's rule kept). The one pixel check allowed is at a handover, in a settled frame: two drawings of the same Book must match (the cube's static face and the curl, the still image and the curl; #187, #188).
- **What `frames:check` measures:** without an option, four motions, at desktop and phone size, 3 runs each: the Opening on a first visit, the Opening, a Page Turn forward and the Switch cube, each Book's (the first visit Book 1's, the cube every neighbouring pair's), each as rAF gaps over 60 frames; and the px a Book moves after a Switch settles. The first visit (#384) is per run a new browser (no HTTP cache, no compiled GPU programs, which macOS keeps for an app across its runs and profiles: `scripts/metal-cache.mjs` empties that cache of Playwright's own browser, never of another), the build behind a throttled 9 Mbit/s, 150 ms line (`scripts/throttle.mjs`), a tap on Book 1 0.5 s and 3 s after the Shelf's first byte, its rAF gaps from the Opening's View Transition to 60 frames after it (the Cover Turn), then the same as a second visit in that browser; and the frames the Covers' rise is drawn in, on both visits. A bounce gets no number; its strip is judged by eye.
- **Which build it measures (#467):** the release build, the plain files Visitors get (ADR-0010), for both sides: each side's own `release.mjs --build-only`, served by this checkout's `scripts/static-serve.mjs`. It uploads nothing. `--server` measures the server build instead, again for both sides, for when Edit mode brings a server back; a `main` from before #365 can be compared only that way. The two builds are not equally smooth: on 2026-12-25, on a second visit at phone size, the server build paused for about 0.1 s as the Opening's zoom started in 10 of 48 visits, the release build in 0 of 72. The report's first line names the build.
- **Many first visits (#421):** `pnpm frames:check --first-visits 24` measures only the Opening on a first visit, 24 runs per build, the two builds taking turns run by run and the first one alternating, so a Mac that slows down slows both alike. `--size phone` and `--tap 0.5` limit it to one size and one tap delay. It prints every run, and how many had a frame of 100 ms or more, any frame over 25 ms, and a Covers' rise drawn in 10 frames or fewer (a reload counts in all three). Use it, besides the usual check, before the PR of a change to what is drawn on the Shelf or in the Opening: a freeze in one visit of ten doesn't show in 3 runs. The rules below mark it too, but over so many runs `main`'s worst one is often bad, so read the counts first. They have no threshold: a branch with higher ones than `main` goes to the Owner with the numbers.
- **A regression is:**
  - a median longest gap more than 12 ms longer than `main`'s; or
  - more frames over 25 ms in the median run than in `main`'s worst run (its highest count of the 3), gaps counted in whole ms as the table prints them (a frame one vsync late on a 120 Hz screen is 25.0 ms, not over; #339). Phones stutter at random, `main` too, so a slow frame `main` itself shows in one run doesn't count (#373); or
  - a Book that moves more than 0 px after a Switch; or
  - a first visit's Opening that is worse, by the two rules above, than the second visit's in the same build: a first visit has to be as smooth as a later one. Nor may its Covers' rise be drawn in fewer than half the frames of the second visit's, or of `main`'s first: a rise is whole or lost. A tap that reloads the page instead of playing the Opening counts as a run with every frame dropped.
  
  12 ms is above the 8 ms two builds of the same code differ by, and below the 16 ms a 50 ms task in the grow adds (#273). A run doesn't count when `main` itself has most frames over 25 ms: the Mac was throttled or busy, so run it again with nothing else building. A regression goes to the Owner with the numbers before the PR (never ship a motion that got less smooth).

- **When the local checks run:** `frames:check` only for a change to what runs during a motion (`packages/page-curl`, the Book viewer, the Switch and its cube, the Opening, anything loaded during one). `e2e:real` only for a change to a motion or the layout. Text, Edit mode and seed changes run neither. While building, only the tests of what changed run; the full `pnpm e2e`, and these two where they apply, run once before the PR, and again only after a change that can affect their result (#434).
- **The session looks at the real Books (#410):** before a PR with a visible change opens, the session itself looks at the real Books on a production build, at 390×844 and 1280×800 or larger, on the Pages the change touches, with their edges enlarged, and says in Evidence what it looked at. It judges whether the screen looks good, not only that nothing is broken, and names whatever looks wrong, also outside the ticket. A change of look starts with pictures the Owner approves, before any code (#434; `AGENTS.md`, "Pull requests" step 2). Pictures of the real Books stay in a private folder, never in the repo, `pr-assets`, an issue or a PR.
- **A pixel tolerance** is set when the test is written: measure the difference on CI's software WebGL and on the Mac's GPU, take the larger, double it, and show both measurements in the PR. If it fails later with no code change, raise it by the same rule and say so in the PR. No retries, no quarantine lane.
- **Not tested:**
  - screenshot baselines (`toHaveScreenshot`)
  - Storybook or visual tests of components
  - every Site language × size on CI (the `@screenshots` tests run locally, for PR pictures only)
  - an e2e test for what a unit test covers, or for something no Visitor or Owner would notice
  - motion frame by frame on CI
  - automated Safari or iPhone runs
- **Budget:** CI e2e stays under 8 minutes; a slower run gets a warning. Since #380 (2026-12-25) CI runs the suite on the server build and on the release build, each split into six parts that run side by side, and the budget is for each part: whole, the server build's had grown to 19.6 minutes. More parts are not the answer to a suite that grows: cut or merge tests first. It was 5 until 2026-12-23, but the same tests take 4.4 to 7.2 minutes depending on the machine GitHub assigns, so 5 measured the machine, not the suite. A ticket that pushes it over cuts or merges tests to get back under.
- **Seams per ticket:** a spec's grill settles its seams (its Testing Decisions). `/to-tickets` copies them, and each acceptance criterion ends with its seam: `[unit]`, `[e2e]`, `[e2e:real]`, `[frames:check]`, `[strip]` or `[by hand]` (the session's own look, or the Owner's hand). A ticket session takes those as confirmed by the Owner (that is `tdd`'s "confirm seams with the user"). It asks the Owner only when it needs a seam the ticket doesn't name, or a new script or tool.

## Considered Options

- **Timing bounds on CI, scaled for software WebGL** (#271's `frameBudget`): rejected; they still failed at 25×, and they could not catch a dropped frame anyway.
- **Stepping the clock through a motion and comparing each frame to saved references** (Playwright `page.clock` on SwiftShader): rejected; the references break on every design change, and they differ between CI and the Mac. The Owner's eye on a strip finds the bugs that matter.
- **Retries or a quarantine lane for flaky tests**: rejected; a retry hides the cause, and a lane is more machinery than three Books need.
- **The ticket session confirms its seams with the Owner**: rejected; it is one question per ticket about something the spec's grill already settled.
