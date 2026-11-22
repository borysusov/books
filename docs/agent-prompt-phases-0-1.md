You are setting up a new repository and building a prototype. Work autonomously through Phase 0 and Phase 1 of the plan, then stop and report. Do not start Phase 2 or anything after it.

## Context

This project is a small site presenting three illustrated children's books. Its centrepiece is a page-turn viewer: the visitor drags a page with the mouse or a finger and it bends like the Curl animation in Apple Books on iPhone. The riskiest part is whether that bend can be made to look and feel like the iPhone in the browser, so we prove it first in a prototype before building the real site.

The prototype exists for one purpose: to let me judge, in detail and side by side with a real iPhone, how close the page turn is to Apple Books. Fidelity to the Books Curl — its shape, shading and feel under the finger — is the acceptance bar. A page turn that merely works is not the goal. Code structure can be rough; the turn itself should be as polished as you can make it.

After the prototype I will hold a design review, and later phases of the plan may change — which is why you must not build ahead.

The full plan is in `docs/plan.md`. Read it completely before doing anything. Phases 0 and 1 are the ones to execute. The "Viewer" section is the specification for the prototype, the "Decisions" table gives the exact versions to pin, and the "Pitfalls for the coding agent" section lists things that have changed recently and that you are likely to get wrong from memory.

## What to do

**Phase 0 — repository scaffold.** Follow the Phase 0 tasks and acceptance criteria in the plan: a pnpm workspace (`poc`, `packages/*`, `apps/*`), pinned versions, root TypeScript and ESLint config, `.gitignore`, `.nvmrc`, `README.md`, and `AGENTS.md` containing the plan's "Pitfalls" section. `packages/page-curl` and `apps/site` are empty stubs with only a `package.json`. Do not install Next.js, React or Tailwind yet.

**Phase 1 — page-curl PoC in `poc/`.** Follow the Phase 1 tasks and acceptance criteria: Vite + TypeScript + three.js, no React. One book with a cover and a few pages, turned by dragging. Implement the cylinder curl in a vertex shader (option A in the plan), the axis-from-pointer maths, the gesture state machine, the release spring, and the tuning panel with an FPS counter and JSON export. Generate placeholder page images with a script (a grid, a large page number and some small text, so sharpness and distortion are easy to judge); also load any real images I drop into `poc/public/pages/`.

The target is the iPhone experience: one page filling a portrait screen on a white background, turned forward by dragging from the right edge and back by dragging from the left edge. In the plan this is `single` mode, and it must be complete and polished. The plan's `spread` mode means two pages side by side, as in an open book on an iPad or a desktop; it is secondary. Add it only after `single` meets every acceptance check, and say in the report if you left it out.

Design targets to get right in `single` mode, all from the plan's "Viewer" section: the grabbed point stays under the finger for the whole drag; the page wraps around a moving cylinder rather than folding flat; the back of the turning page shows the front content mirrored and whitened; a soft shadow falls on the page beneath and grows as the page lifts; there is a slight self-shadow near the fold and a subtle highlight on the curve; on release the page completes or returns depending on position and velocity, with a critically damped spring; a tap on the edge zone turns the page; text and fine lines are sharp at rest and stay readable while curved.

## Quality bar

I will not accept a compromise on the turn itself. Concretely: no flat fold standing in for a bend; no visible faceting of the mesh at any drag angle; no lag between the finger and the page; no blur or shimmer on the page texture; no jump when a drag starts or when the spring settles; no dropped frames on a phone. If you cannot reach one of these, do not lower the bar and do not hide the gap behind a default. Keep the best version you have and tell me exactly what falls short and why.

Getting this right is the work of this phase, so spend the time on it. After the first working version, take screenshots of your own mid-turn poses, compare them with the reference frames, and keep refining until you can find no remaining difference that you are able to fix.

## Built for comparison

I will hold a phone running Apple Books next to this prototype, so build the tools that make that comparison precise:

- **Layout.** On a phone the page fills the viewport as it does in Books, with the tuning panel collapsed behind a small toggle so it never covers the page. On desktop, show the page at phone proportions in the centre with the panel at the side.
- **Slow motion.** A time-scale control (1×, 0.5×, 0.25×, 0.1×) that slows the release spring and programmatic turns, so the shape of the curl can be inspected.
- **Freeze and scrub.** A way to hold the page mid-turn and move the turn progress with a slider, so a pose can be matched against a paused screen recording.
- **Record and replay.** Record the pointer path of a drag and replay it exactly, so the same gesture can be compared before and after a parameter change.
- **Reference media.** If `poc/public/reference/` contains a video or images (I will put Books screen recordings there), show them beside the canvas with a scrubber, and offer a semi-transparent overlay mode with an opacity slider.
- **Presets.** A default preset that is your best match to Books, plus reset, export and import of parameter sets as JSON.

The bar is that, side by side, I cannot tell the turn apart from Books. The plan has no frame-by-frame reference for Apple's animation, so use what I provide. Before implementing, look in `poc/public/reference/`. If it contains screen recordings of Books, extract frames from them (for example with ffmpeg) and study them: the curl radius relative to the page width, how the fold line moves and rotates with the finger, how white the back of the page is, the extent and softness of the shadow, the highlight, and the timing and easing of the release. Derive your default preset from those measurements and record them in `poc/NOTES.md`. If the folder is empty, build the closest result you can from the plan and tell me the defaults are untuned.

You cannot hold an iPhone, so do not claim the result matches Books. Tell me which aspects you were able to judge from the recordings and which only I can judge on a device.

Keep the maths in pure, unit-tested TypeScript functions in `poc/src/curl/math.ts`, with the GLSL mirroring them. The plan's formulas for the deformation and for the axis are our own derivation, not copied from a reference implementation, so the unit tests listed under Phase 1 acceptance are the check that they are right. If a test shows a formula is wrong, fix the maths, keep the test, and tell me what was wrong.

Create `poc/NOTES.md` with a short template for my manual comparison against Apple Books (what matches, what does not, chosen parameter values, decision on shader vs CPU, decision on single vs spread). Leave the answers blank — I fill that in on real devices.

## Rules

- Pin the exact versions from the plan's "Decisions" table, with no `^` or `~`. Before pinning each one, confirm it exists with `pnpm view <pkg>@<version> version`. If a pinned version does not exist or will not install, stop and tell me rather than choosing a different one.
- The plan has no version for a few small things (for example `@types/node`, a Vite plugin if you need one). For those, pick the current stable release, pin it exactly, and list each one in your final report.
- Treat the plan's "Not verified" section as real uncertainty. When you rely on one of those items, check it against the official documentation or by running it, and report what you found.
- The parameter values in the plan's table are starting points to be tuned by eye. Wire all of them to the tuning panel rather than hard-coding them.
- Rendering must be on demand: the animation loop runs only while the pointer is down or the spring is settling.
- Commit at the end of each phase with a clear message. Do not create a remote and do not push; I will add the GitHub remote myself.
- Do not add anything the plan puts out of scope for these phases: no React, no Next.js, no editor, no image pipeline, no CI, no deployment.

## Verifying your work

Run every command in the Phase 0 and Phase 1 acceptance criteria and make them pass. For the prototype, also start the dev server and exercise the drag yourself with a headless browser if you have one available: confirm the canvas renders, a drag past the middle turns the page, a short drag springs back, and there are no console errors. I will do the phone and side-by-side checks, so finish by telling me the exact command to start the server for LAN access and what URL to open on a phone.

## When you are done

Stop and give me a short report:

1. What was built, by phase, and the result of each acceptance check (pass, fail, or not run and why).
2. Every deviation from the plan and the reason.
3. Versions you chose yourself.
4. What you verified from the "Not verified" list and what you found.
5. Anything in the plan that turned out to be wrong or unclear.
6. Known rough edges in the prototype, and where you expect it to differ from Books, so I know what to look at first.

If you hit something that blocks a phase's acceptance criteria and that you cannot resolve within the plan, stop and ask instead of working around it.
