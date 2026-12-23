# Two Page Turns each way in frames:check

`pnpm frames:check` records one Page Turn forward per Book and size. It does not go back to two, or to Turns back (dropped in #308).

## Why this is out of scope

Each Turn is measured over 3 runs, at desktop and phone size, for every Book. A second Turn each way added about 3.7 minutes to every run (#342), and `frames:check` runs on the owner's Mac before every PR that changes a motion. One Turn already records 60 frames of rAF gaps per row, which is enough for ADR-0009's regression rule.

Coming back to this needs a measured case: a regression that one Turn missed and more would have caught.

## Prior requests

- #375: "frames:check: Page Turns headings print 60 frames since PAGE_TURNS is 1"
