# AGENTS.md

Instructions for coding agents working in this repository. The full plan is in `docs/plan.md`; the section below is copied from it ("Pitfalls for the coding agent").

## Pitfalls for the coding agent


**Next.js 16 / 16.4** ([Next 16](https://nextjs.org/blog/next-16), [Next 16.4](https://nextjs.org/blog/next-16-4))
- [ ] `proxy.ts` exporting `proxy` (Node runtime), not `middleware.ts`. With next-intl: `src/proxy.ts` default-exports `createMiddleware(routing)` ([next-intl](https://next-intl.dev/docs/routing/setup)).
- [ ] `params`, `searchParams`, `cookies()`, `headers()`, `draftMode()` must be awaited; `params` in metadata image routes is async too.
- [ ] `next lint` is removed and `next build` does not lint. The `lint` script is `eslint .`, flat config.
- [ ] Turbopack is the default for `dev` and `build`; no webpack config.
- [ ] A new create-next-app enables Cache Components (`cacheComponents: true`). Write for that model: `'use cache'`, `cacheLife`, `cacheTag`; `experimental.dynamicIO` and `experimental.ppr` no longer exist. On book pages use `export const ensureStatic = 'navigation'`.
- [ ] `revalidateTag(tag, 'max')` takes two arguments; `updateTag()` works only in Server Actions. Calling it from a Route Handler does not refresh the client cache of an open page ([docs](https://nextjs.org/docs/app/api-reference/functions/revalidateTag)).
- [ ] `next/image`: `qualities` defaults to `[75]`, `minimumCacheTTL` is 4 hours, `images.remotePatterns` replaces `domains`, a local `src` with a query string needs `images.localPatterns`.
- [ ] Server Actions: 1 MB body limit (`experimental.serverActions.bodySizeLimit`). Files go through a Route Handler (`request.formData()`) or a presigned PUT ([docs](https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions)).
- [ ] The built-in Origin check exists only for Server Actions and lets requests without `Origin` through. In Route Handlers check `Origin` yourself and reject when it is missing.
- [ ] `serverRuntimeConfig`/`publicRuntimeConfig` are removed — env only.
- [ ] If large files get cut off on the way to a Route Handler, check the proxy's request-body buffer limit (option name and value are unconfirmed, see "Not verified").
- [ ] Frequent security releases: stay on the latest 16.4.x patch.
- [ ] App Router: components in `app/` are server components by default. `'use client'` goes on the first line of a file that uses state, effects or browser APIs; everything such a file imports goes into the client bundle. three.js and the editor are imported only from client files and only through `next/dynamic`.
- [ ] A server component can pass only serialisable props to a client component: no functions, no class instances.

**TypeScript, Tailwind, npm tags**
- [ ] TypeScript 6.0.3. Do not install `typescript@latest` (that is 7.0.2).
- [ ] Tailwind v4: `@import "tailwindcss";` in `globals.css`, `postcss.config.mjs` with `@tailwindcss/postcss`. There is no `tailwind.config.*` file.
- [ ] `prisma@latest` points to 8.0.0-rc.34; if a database ever appears, use `prisma@7.10.1` ([npm](https://registry.npmjs.org/prisma)). `next-auth@latest` is v4.
- [ ] `@dnd-kit/react` (0.x) is a different API; we use `@dnd-kit/core` + `@dnd-kit/sortable`.

**three.js r187** ([color management](https://threejs.org/manual/en/color-management.html), [ImageBitmapLoader](https://threejs.org/docs/pages/ImageBitmapLoader.html), [r187](https://github.com/mrdoob/three.js/releases/tag/r187))
- [ ] In a `ShaderMaterial`, end the fragment shader's `main()` with `#include <colorspace_fragment>`. Do not use `RawShaderMaterial` (conversion is manual there).
- [ ] `texture.colorSpace = SRGBColorSpace` on every page texture; `renderer.toneMapping = NoToneMapping`.
- [ ] `ImageBitmapLoader`: options are set before loading, `{ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }`. `Texture#flipY` and `#premultiplyAlpha` are ignored for ImageBitmap.
- [ ] r187: the pixel ratio is applied to the canvas only in `setViewport()`/`setScissor()` — check resizing at DPR 2–3.
- [ ] r186 removed `PCFSoftShadowMap`; r183 deprecated `Clock` (use `Timer`). Shadow maps are not needed at all.
- [ ] Import from `three`, not from `three/webgpu`.

**Browsers and platform**
- [ ] `ResizeObserverEntry.devicePixelContentBoxSize` does not exist in Safari — fall back to `contentRect × devicePixelRatio` ([caniuse](https://caniuse.com/mdn-api_resizeobserverentry_devicepixelcontentboxsize)).
- [ ] The viewer is a client component, loaded with `next/dynamic(..., { ssr: false })` from a client wrapper.
- [ ] React Strict Mode mounts effects twice: cleanup must call `renderer.dispose()` and release geometry, material, textures, observers and listeners.
- [ ] Railway's filesystem is ephemeral: write nothing to disk in production.
- [ ] R2: presigned URLs work only on the S3 endpoint, not on a custom domain; no POST forms; `r2.dev` is for development only ([R2](https://developers.cloudflare.com/r2/api/s3/presigned-urls/), [public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)).


## UI components

Every UI building block (dropdown, dialog, sheet, popover, button, tooltip, …) comes from `packages/ui` and is imported as `@books/ui` (ADR-0006). If one is missing, add it there with the shadcn CLI (`pnpm dlx shadcn@<pinned version> add <component>`, version in `docs/plan.md`), then restyle it to the Design decisions in the plan. Never hand-roll one inside a feature or the app.

## Privacy

This repository and its issues are public. Never put personal information about the people behind the project, or anything from the real Books (titles, authors, text, illustrations, scans), into code, tests, fixtures, docs, commit messages, issues or PRs. Use placeholders; real content lives only in R2.

## Pull requests

Every ticket ships as its own PR, and the owner reviews and merges it. Only docs from grill sessions go to `main` directly. This replaces `/implement`'s "commit to the current branch" and `/implement-spec`'s single integration branch.

1. Claim the ticket first. If the issue already has an assignee, or a `ticket/<n>-*` branch exists on `origin`, another session owns it: stop and tell the owner. Otherwise `gh issue edit <n> --add-assignee @me`, then branch from an up-to-date `main`: `ticket/<n>-<slug>`.
2. Build as `/implement` says (`tdd`, then `code-review`), commit, push.
3. `gh pr create` with the ticket's title. The body starts with `Closes #<n>` and follows the `pr` skill: Summary, Evidence, Merge Danger.
4. Evidence: for a visible change, before and after screenshots at phone (390×844) and desktop (1280×800) size; otherwise the failing and passing test runs. Screenshots go on the `pr-assets` branch, never on `main`: `git worktree add /tmp/pr-assets-<n> origin/pr-assets`, add PNGs under `<n>/`, commit, `git push origin HEAD:pr-assets`, remove the worktree, then embed `https://raw.githubusercontent.com/borysusov/books/pr-assets/<n>/<file>.png`. Placeholder content only (see Privacy).
5. To bring a PR branch up to date with `main`, rebase it onto `origin/main` and `git push --force-with-lease`. Never merge `main` into a PR branch: PRs land with "Rebase and merge", which drops merge commits and replays the original commits, so a conflict resolved in a merge commit comes back.
6. Never merge your own PR.

End every issue, PR and comment body an agent writes with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`; commits carry the `Co-Authored-By` line.

## Agent skills

### Issue tracker

Issues live in this repo's GitHub Issues, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
