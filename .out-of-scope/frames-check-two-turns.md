# Two Page Turns each way in frames:check

`pnpm frames:check` records one Page Turn forward and one back per Book and size (`PAGE_TURNS = 1`). It does not go back to two each way.

## Why this is out of scope

Each Turn is measured over 3 runs, at desktop and phone size, for every Book. A second Turn each way added about 3.7 minutes to every run (#342), and `frames:check` runs on the owner's Mac before every PR that changes a motion. One Turn each way already records 60 frames of rAF gaps per row, which is enough for ADR-0009's regression rule. The headings now name the frames each row covers, taken from `PAGE_TURNS` (#340), so the printed output stays correct with one Turn.

Coming back to this needs a measured case: a regression that one Turn each way missed and two would have caught.

## Prior requests

- #375: "frames:check: Page Turns headings print 60 frames since PAGE_TURNS is 1"
