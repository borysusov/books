# Plan: three-book site with an Apple Books–style page curl

Status as of 2026-11-22; updated 2026-11-23 after the grill-me session (decisions in `docs/adr/`, vocabulary in `GLOSSARY.md`). This is an implementation plan for a coding agent. Versions, prices and limits come only from research notes with links; anything derived by us (formula derivations, starting constants) is labelled as such.

## Summary

- **Order of work:** (0) scaffold ✔ → (1) page-curl PoC ✔ → grill-me ✔ → (2) feature packages + Turborepo → (3) public site, deployed as a static site (ADR-0010, #365) → (4) sign-in + Edit mode, with a server again (launch does not wait for it) → (5) Switch, Opening + polish → (6) shop stubs on. Phases 2+ are provisional; four topics get their own grilling session first (see "Open questions").
- **Architecture (ADR-0001):** a modular monolith. One Next.js app is a thin shell over feature packages (`features/books`, `features/editor`, `features/auth`, `packages/page-curl`, `packages/ui` with shadcn/ui components, ADR-0006) with public entry points only and lint-enforced boundaries; pnpm workspaces + Turborepo. A future personal hub app imports the same packages. No micro-frontends.
- **Site stack:** Next.js 16.4.6 (App Router) + React 19.3.1 + TypeScript 6.0.3 + Tailwind 4.3.5 + shadcn/ui (ADR-0006), Node 24 LTS, pnpm 12.21.0.
- **Page turn:** a custom viewer on three.js r187 (`WebGLRenderer` + `ShaderMaterial`, WebGL2). The page is a mesh; the cylinder bend is computed in the vertex shader; the curl axis is derived from the grab point and the pointer position. Ready-made flipbook libraries do not give this kind of pointer-following bend.
- **Screens:** a home screen with the Shelf (Book thumbnails); a Book opens with the Opening animation; a vertical swipe, wheel or ↑/↓ Switches to the next Book like a cube rotating on a spring, a horizontal drag turns Pages. The Book screen has a fixed layout and never scrolls. One Page on phones, a Spread on wide screens; every Book is a Spread (the per-Book "always one page" override was removed in #289). Details in "Design" under Decisions.
- **Edit mode (ADR-0002, ADR-0008):** on the live site, after launch. Owners (an allow-list of Google accounts) sign in and land in Edit mode: the real home and Book screens rendered from the draft, where text is edited in place, every change autosaves to the draft, and Publish makes it live. Text only: no layout grid, no uploads, no settings. Visitors never sign in. Details in "Edit mode" under Decisions.
- **Content (ADR-0003):** `draft.json` and `published.json` in Cloudflare R2 with conditional writes; no database (sign-in needs none either, ADR-0007). Books and their images always come from a local seeding command; the seed keeps text already in the store (ADR-0008).
- **Privacy (ADR-0004):** originals only in a private R2 bucket; public web copies (1024/2048/4096, AVIF + WebP) only for the Cover, the Preview (default: Cover + 10 Pages, set per Book), the Pastedown and the Back cover.
- **Languages:** Site language ru, be, pl, en in every URL (`/be/books/<slug>`), negotiated from `Accept-Language` with fallback en; each Book keeps its own Book language (Belarusian or Russian), and its Title is always the printed one (ADR-0005). Layouts take labels of any length; errors follow the Site language. Details in "Languages" under Decisions.
- **Selling:** planned from day one as stubs only: `buyUrl` on a Book and a feature flag; the End card shows an e-mail button now.
- **Quality:** Vitest, Playwright on real gestures, motion measured on a real GPU and judged by eye; the seams, what each catches and what is not tested are in ADR-0009 (no Storybook).
- **Hosting:** the first Release is a static site on Workers static assets (an assets-only Cloudflare Worker), deployed with `cf`, built on the Owner's Mac, images in the build (ADR-0010). With Edit mode: Railway (EU West, Amsterdam) for the app, R2 for content and images.

## Decisions

### Versions (pin exactly, no `^`)

| What | Version | Why | Source |
|---|---|---|---|
| next | 16.4.6 | The owner wants to try Next.js in practice; static pages, a client-only WebGL island and the editor in one codebase | [npm](https://registry.npmjs.org/next) |
| react / react-dom | 19.3.1 | Ships with Next 16.4 | [npm](https://registry.npmjs.org/react) |
| @types/react | 19.3.0 | For React 19.3 | [npm](https://registry.npmjs.org/@types/react) |
| Node.js | 24 LTS (`.nvmrc` = `24`) | Maintenance LTS until 2028-04-30, inside every package's engine range; look up the exact patch before pinning | [schedule.json](https://raw.githubusercontent.com/nodejs/Release/main/schedule.json) |
| pnpm | 12.21.0 (`"packageManager"`) | Commit `pnpm-lock.yaml`; `--frozen-lockfile` in CI | [npm](https://registry.npmjs.org/pnpm) |
| typescript | 6.0.3 | typescript-eslint 8.73.0 requires `<6.1.0` | [npm](https://registry.npmjs.org/typescript-eslint) |
| tailwindcss + @tailwindcss/postcss | 4.3.5 | CSS-first, no config file | [Tailwind](https://tailwindcss.com/docs/installation/framework-guides/nextjs) |
| shadcn (CLI) | 4.23.1 | Copies component source into `packages/ui` (ADR-0006); run as `pnpm dlx shadcn@4.23.1 add <component> -c packages/ui`. Not a dependency: its `shadcn/tailwind.css` (Radix `data-state` variants) is not needed with Base UI. Looked up 2026-12-01 | [npm](https://registry.npmjs.org/shadcn) |
| @base-ui/react | 1.9.0 | The primitives under shadcn/ui (focus, keyboard, Esc, ARIA). Base UI, not Radix: it is the CLI's default (`shadcn init --defaults` = the `base-nova` style), so registry components arrive written for it. Looked up 2026-12-01 | [npm](https://registry.npmjs.org/@base-ui/react) |
| class-variance-authority / cn / lucide-react / tw-animate-css | 0.7.1 / 0.5.2 / 1.84.0 / 1.4.0 | What the shadcn components import: variants, class merging (shadcn's `cn` replaces clsx + tailwind-merge), icons, enter/exit animations. Looked up 2026-12-01 | [npm](https://registry.npmjs.org/cn) |
| three + @types/three | 0.187.0 (r187) | `WebGLRenderer` is the recommended path for pure WebGL2; three's minor releases are breaking | [npm](https://registry.npmjs.org/three), [manual](https://threejs.org/manual/en/webgpurenderer) |
| zod | 4.6.7 | Manifest schema (`features/books`), looked up 2026-12-01 | [npm](https://registry.npmjs.org/zod) |
| sharp | 0.35.5 | Cutting derivatives; prebuilt binaries read TIFF | [sharp](https://sharp.pixelplumbing.com/install/) |
| eslint / eslint-config-next / typescript-eslint | 10.15.0 / 16.4.6 / 8.73.0 | Flat config; what create-next-app installs | [npm](https://registry.npmjs.org/eslint) |
| vitest | 5.1.1 | Unit tests for the maths and the pipeline | [npm](https://registry.npmjs.org/vitest) |
| prettier | 3.10.2 | Formatting: `pnpm format`, checked by `pnpm check` and in CI; `singleQuote`, `printWidth` 120 (#309) | [npm](https://registry.npmjs.org/prettier) |
| @playwright/test | 1.65.1 | E2E: dragging on the canvas, screenshots | [npm](https://registry.npmjs.org/@playwright/test) |
| @axe-core/playwright | 4.14.1 | The axe check in e2e (#436): WCAG 2.2 A and AA rules on the home screen, Book info, language menu, Book screen and End card. Deque's own package, the one Playwright's docs use; released 2026-11-24, not deprecated; its version follows axe-core's. Looked up 2026-12-24 | [npm](https://registry.npmjs.org/@axe-core/playwright), [Playwright](https://playwright.dev/docs/accessibility-testing) |
| next-intl | 4.15.3 | Phase 4: peer `next ^16`, `proxy.ts` | [npm](https://registry.npmjs.org/next-intl) |
| @aws-sdk/client-s3 + s3-request-presigner | 3.1175.0 | Phase 6: presigned PUT to R2 (alternative: aws4fetch 1.0.20) | [R2 docs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) |
| iron-session | 9.1.1 | Phase 4: the Owner session as an encrypted httpOnly cookie (ADR-0007). v9 types reads as `Partial<T>` and throws on a `Date`, so store `signedInAt` as a number. Looked up 2026-12-01 | [npm](https://registry.npmjs.org/iron-session) |
| openid-client | 6.9.1 | Phase 4: Google sign-in (discovery, PKCE, `state`, ID token validation), ADR-0007. Looked up 2026-12-01 | [npm](https://registry.npmjs.org/openid-client) |
| cf | 1.2.0 | Cloudflare's CLI; deploys the Release as an assets-only Worker (`pnpm release` runs `cf deploy out`, ADR-0010); an exact dev dependency of `apps/site`, so `pnpm exec cf` runs this version. Needs Node 22.19+. Uses no other Cloudflare CLI: it hands off only to one a project lists in package.json. `workerd` (its local runtime) is installed with its build script declined in `pnpm-workspace.yaml`, as deploy does not run it. Looked up 2026-12-21 | [npm](https://registry.npmjs.org/cf), [releases](https://github.com/cloudflare/cf/releases), [docs](https://developers.cloudflare.com/cf/get-started/) |


### Rejected

| What | Why | Source |
|---|---|---|
| WebGPU / `WebGPURenderer` | Marked experimental; `ShaderMaterial` and `onBeforeCompile` do not work in it (TSL required). WebGPU reach ~88.6% versus ~97.3% for WebGL2 | [manual](https://threejs.org/manual/en/webgpurenderer), [caniuse](https://caniuse.com/webgpu), [caniuse](https://caniuse.com/webgl2) |
| react-three-fiber 9.8.2 | An extra layer for one imperative page; peer `react <19.4` ties React upgrades to it | [npm](https://registry.npmjs.org/@react-three/fiber) |
| Ready-made flipbook libraries | `page-flip` 2.0.7 and `react-pageflip` 2.0.3 were last released in 2021; turn.js v3 is jQuery with a non-commercial licence; `3d-flip-book` is GPL-2.0, 2020; Real3D/DearFlip are paid PDF viewers; the Wawa R3F book turns on click, no drag; Mantine Book requires Mantine 9 | [page-flip](https://registry.npmjs.org/page-flip), [turn.js](https://github.com/blasten/turn.js), [3d-flip-book](https://registry.npmjs.org/3d-flip-book), [Real3D](https://real3dflipbook.com/), [Book.jsx](https://raw.githubusercontent.com/wass08/r3f-animated-book-slider-final/main/src/components/Book.jsx), [Mantine Book](https://registry.npmjs.org/@gfazioli%2Fmantine-book) |
| Fragment-only curl (single quad) | No real silhouette or perspective, hand-made edge antialiasing, awkward touch inversion (inference in the notes) | [gl-transitions](https://raw.githubusercontent.com/gl-transitions/gl-transitions/master/transitions/InvertedPageCurl.glsl) |
| Vercel Hobby | Terms allow personal/non-commercial use only | [Vercel terms](https://vercel.com/legal/terms) |
| Cloudflare Workers for image processing | sharp does not run there: its Wasm build needs multi-threaded Wasm, an isolate has 128 MB | [sharp](https://sharp.pixelplumbing.com/install/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Auth.js (next-auth) | `latest` = v4 (4.24.15), v5 is still 5.0.0-beta.32; the project moved under Better Auth (ADR-0007) | [npm](https://registry.npmjs.org/next-auth), [authjs.dev](https://authjs.dev/getting-started/migrating-to-v5) |
| Better Auth 1.7.29 | Works without a database (stateless cookies), but brings plugins, adapters and its own cookie layout we would not use (ADR-0007) | [npm](https://registry.npmjs.org/better-auth), [sessions](https://better-auth.com/docs/concepts/session-management) |
| Arctic | Deprecated by its author in July 2026 | [GitHub](https://github.com/pilcrowonpaper/arctic) |
| TanStack Redact 0.3.1 (React in the browser, #312) | Its `<ViewTransition>` never animates (a deliberate downgrade: "No browser snapshots, animations, transition styles or animation callbacks"; native animation is a Vite-only experiment, and `withRedact()` for Next takes no options), so the Opening and the reduced-motion crossfade would become jumps. Also, every page failed to hydrate: a `useId()` under an unnamed `<ViewTransition>` (`ScreenFade`) gets a different id than React gave on the server ([redact#198](https://github.com/TanStack/redact/issues/198)). Saving was ~34 KB gzip per screen (8%). Checked 2026-12-06 | [support](https://github.com/TanStack/redact/blob/main/docs/REACT_19_3_SUPPORT.md), [Next doc](https://github.com/TanStack/redact/blob/main/docs/next.md) |
| Database, CMS | A JSON manifest is enough for 3 books; a CMS gets in the way of live preview in our own viewer (inference in the notes). Sign-in needs none either (ADR-0007, 2026-12-01) | — |
| KTX2/Basis (GPU texture compression) | Block artefacts on fine lines and text; with 4–8 textures in memory (11 per Book since #405) the saving is not needed (inference in the notes, not tested) | — |
| TypeScript 7.0.2 | Native port without a compiler API; typescript-eslint does not accept it | [TS 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) |
| react-grid-layout, react-dropzone, file-type | Edit mode edits text only, with no layout grid and no uploads (Edit mode session, 2026-12-01). A drag-and-snap grid, if ever wanted, is its own ticket with dnd-kit | — |
| Railway Bucket for public images | Public buckets are not supported | [Railway](https://docs.railway.com/storage-buckets) |

### Conflicts between research notes, and how they were resolved

Rule: when notes disagree, the more specific finding from a primary source wins.

1. **Storage.** One note recommended a Railway Bucket; another found in Railway's docs that buckets cannot be public. Decision: test stage — originals in git-ignored `content/originals/`, derivatives in `public/books/` (committed); production — Cloudflare R2: a private bucket for originals, a public bucket on a custom domain for derivatives; the app runs on Railway.
2. **Derivative size.** One place resizes by width, another by the long side. We use the long side: 19% of Android devices have `MAX_TEXTURE_SIZE` below 8191, so the safe ceiling is 4096 ([web3dsurvey](https://web3dsurvey.com/webgl2/parameters/MAX_TEXTURE_SIZE)).
3. **Node.** The notes allow 24 and 26. We take 24; Railway's builder support for 24/26 was not checked.
4. **Mesh density** (48–96 versus 64–128) and **WebP quality** (80 versus 85–90) are starting values; see `config.ts` below.

## Pitfalls for the coding agent

`AGENTS.md` points here; this is the only copy.

**Next.js 16 / 16.4** ([Next 16](https://nextjs.org/blog/next-16), [Next 16.4](https://nextjs.org/blog/next-16-4))
- [ ] `proxy.ts` exporting `proxy` (Node runtime), not `middleware.ts`. With next-intl: `src/proxy.ts` default-exports `createMiddleware(routing)` ([next-intl](https://next-intl.dev/docs/routing/setup)).
- [ ] `params`, `searchParams`, `cookies()`, `headers()`, `draftMode()` must be awaited; `params` in metadata image routes is async too.
- [ ] `next lint` is removed and `next build` does not lint. The `lint` script is `eslint .`, flat config.
- [ ] Turbopack is the default for `dev` and `build`; no webpack config.
- [ ] A new create-next-app enables Cache Components (`cacheComponents: true`). Write for that model: `'use cache'`, `cacheLife`, `cacheTag`; `experimental.dynamicIO` and `experimental.ppr` no longer exist. On book pages use `export const ensureStatic = 'navigation'`.
- [ ] `revalidateTag(tag, 'max')` takes two arguments; `updateTag()` works only in Server Actions. Calling it from a Route Handler does not refresh the client cache of an open page ([docs](https://nextjs.org/docs/app/api-reference/functions/revalidateTag)).
- [ ] `next/image`: `qualities` defaults to `[75]`, `minimumCacheTTL` is 4 hours, `images.remotePatterns` replaces `domains`, a local `src` with a query string needs `images.localPatterns`.
- [ ] Instant-navigation insights (dev overlay, #197): the Book screen reads its slug outside `<Suspense>` on purpose and exports `instant = false`. Its Shelf links prefetch it in full, so no click waits on the URL; moving the slug behind a `<Suspense>` made each Opening ~300 ms later (React's Suspense reveal throttle). Dev never prefetches, so dev clicks always pay a request (and ~1 s of compile on the first): judge speed in a production build.
- [ ] Server Actions: 1 MB body limit (`experimental.serverActions.bodySizeLimit`). Files go through a Route Handler (`request.formData()`) or a presigned PUT ([docs](https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions)).
- [ ] The built-in Origin check exists only for Server Actions and lets requests without `Origin` through. In Route Handlers check `Origin` yourself and reject when it is missing.
- [ ] `serverRuntimeConfig`/`publicRuntimeConfig` are removed — env only.
- [ ] If large files get cut off on the way to a Route Handler, check the proxy's request-body buffer limit (option name and value are unconfirmed, see "Not verified").
- [ ] Frequent security releases: stay on the latest 16.4.x patch.
- [ ] App Router: components in `app/` are server components by default. `'use client'` goes on the first line of a file that uses state, effects or browser APIs; everything such a file imports goes into the client bundle. three.js is imported only from client files and only by a dynamic `import()` run in an effect (`useCurlLoaded` in BookViewer.tsx), never at a module's top: not `next/dynamic` or `lazy`, which suspend on their first render even when the code is in, and React holds a Suspense reveal back ~300 ms (the Cover sat still after the Opening, #209). The Shelf starts that import, so the Book screen has the curl's code ready. Edit mode's `features/editor` is small and renders the real text on the server, so it is imported directly.
- [ ] A server component can pass only serialisable props to a client component: no functions, no class instances.
- [ ] The release build (`pnpm release`, ADR-0010, #365) is a static export (`RELEASE=1`, `output: 'export'`), which Next 16.4 refuses with Cache Components ("PPR cannot be enabled in export mode"): that build alone runs without them, keeping `'use cache'` through `experimental.useCache`. A route file that needs a server is `*.server.ts(x)` and left out of it by `pageExtensions`; a route whose segment config exists only under Cache Components (`ensureStatic`, `instant`) has a `page.release.tsx` twin over shared code. Next's route types count only files named `page.tsx`, so such pages take `ScreenProps` (`src/app/screen-props.ts`), not `PageProps`. A Route Handler there needs a static marker, and under Cache Components only `generateStaticParams` is allowed (`robots.ts`, `sitemap.ts`). `<Link prefetch>` (true) in an export build asks the page's own URL, which a static host answers with HTML, and the tap then hangs: the Shelf passes it only outside the release build (`releaseBuild`). Workers static assets revalidates every file by default (`max-age=0, must-revalidate`), so the release writes a `_headers` file keeping the content-hashed files (`/_next/static/*`, `/books/*`) cached, or a tap on a slow connection waits for the Shelf's preloaded Pages and the route's code again ([headers](https://developers.cloudflare.com/workers/static-assets/headers/)). A Worker serves no `404.html` unless told to: `apps/site/cloudflare.config.ts` sets `notFoundHandling: '404-page'` (nearest `404.html` up the path) and `htmlHandling: 'auto-trailing-slash'` (`/en` is `en.html`; `/en/` and `/en.html` redirect to it with a 307) ([HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/), [static sites](https://developers.cloudflare.com/workers/static-assets/routing/static-site-generation/)). `_headers` rules apply to the 404 page too, by the request's path. `scripts/static-serve.mjs` serves the build by these rules, `_headers` included; change it with the config. Check a release change with `pnpm e2e:release` (on the real Books: `E2E_REAL=1 pnpm e2e:release`). On a first visit over a slower line the Shelf shows from its HTML well before its code has run (1.5 s at 3 Mbit/s live): a tap then was a plain link and reloaded the page with no Opening, so an inline script after the Shelf's list (`holdEarlyTaps`, made from the function's own source, so it reads nothing from its module) holds the tap and the hydrated Shelf plays it (#384). A press on ⓘ or the language menu did nothing at all then; the same script keeps the last one and the button plays it once React has it, up to 5 s later (`useEarlyPress`, #431). Local checks never see a first visit unless they make one: a browser keeps compiled shaders across its contexts, so frames:check's first-visit Opening launches a fresh browser per run, behind a throttled line (`scripts/throttle.mjs`).

**TypeScript, Tailwind, npm tags**
- [ ] TypeScript 6.0.3. Do not install `typescript@latest` (that is 7.0.2).
- [ ] Tailwind v4: `@import "tailwindcss";` in `globals.css`, `postcss.config.mjs` with `@tailwindcss/postcss`. There is no `tailwind.config.*` file.
- [ ] `prisma@latest` points to 8.0.0-rc.34; if a database ever appears, use `prisma@7.10.1` ([npm](https://registry.npmjs.org/prisma)). `next-auth@latest` is v4.
- [ ] If dnd-kit is ever added: `@dnd-kit/react` (0.x) is a different API; use `@dnd-kit/core` + `@dnd-kit/sortable`.

**three.js r187** ([color management](https://threejs.org/manual/en/color-management.html), [ImageBitmapLoader](https://threejs.org/docs/pages/ImageBitmapLoader.html), [r187](https://github.com/mrdoob/three.js/releases/tag/r187))
- [ ] In a `ShaderMaterial`, end the fragment shader's `main()` with `#include <colorspace_fragment>`. Do not use `RawShaderMaterial` (conversion is manual there).
- [ ] `texture.colorSpace = SRGBColorSpace` on every page texture; `renderer.toneMapping = NoToneMapping`.
- [ ] `ImageBitmapLoader`: options are set before loading, `{ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }`. `Texture#flipY` and `#premultiplyAlpha` are ignored for ImageBitmap.
- [ ] r187: the pixel ratio is applied to the canvas only in `setViewport()`/`setScissor()` — check resizing at DPR 2–3.
- [ ] r186 removed `PCFSoftShadowMap`; r183 deprecated `Clock` (use `Timer`). Shadow maps are not needed at all.
- [ ] Import from `three`, not from `three/webgpu`.
- [ ] The Opening and the curl (#157, #239, #254): the curl's WebGL renderer, its shaders, its screen-sized drawing buffer and its one GPU query (`getMaxAnisotropy`) are made on the Shelf (`warmUp`, after `loadCurl`), once the Covers' rise is over (`loadInOrder`, #384), and the shaders are drawn with once there, as a new browser compiles them only then. The page's own drawing has the same first-time cost: in a new browser Chrome builds a GPU program for each new kind of drawing (scaled or not, faded or not, a shadow, a gradient, the grain, on whole pixels or not), 0.13–0.3 s a batch with no frame shown. So the Covers rise only once drawn unseen (`holdRise`), and the Opening is played once unseen on the Shelf (`rehearse`, globals.css `[data-rehearsal]`), but not under an open Book info or menu, which it would show over (#413). A new kind of drawing in the Opening or the Cover Turn needs its place there: `pnpm frames:check`'s first visit shows it as a long frame. A tap before all that is held; the curl itself mounts the frame after the Book screen shows, hidden while the View Transition runs, loads its Pages, has their textures drawn in a Worker (`prepare`: fetch, decode and canvas drawing, ~20 ms a Page, off the main thread) and uploads them one per frame (~3 ms each), so the Cover Turns the frame the grow ends. It waits only for the Pages it opens at and the next Turn shows (the Cover and first Page or Spread), which the Shelf preloads after the rise as the copies the viewer picks (`openingPictures`, `guessBox`); the others load behind them (#241). Never create a WebGL context, draw a texture on a canvas, or resize the drawing buffer during the Opening, nor upload several textures in one frame: the grow runs on the main thread, and any task over ~10 ms drops one of its frames.
- [ ] Motion quality never regresses (owner rule, #254; ADR-0009): a change to a motion (the Opening, a Turn, a Switch, a bounce) shows the `pnpm frames` strip before and after, for the owner's eye. A change to what runs during one also shows `pnpm frames:check` (rAF gaps of the Opening, on a first visit too, a Page Turn and the Switch, on desktop and phone sizes, and the px a Book moves after a Switch settles, for the branch against `main` from production builds with the real store, `BOOKS_STORE`; #273). A regression is a median longest gap more than 12 ms longer, more frames over 25 ms in the median run than in `main`'s worst run (#373), or a Book that moves more than 0 px; it goes to the owner before the PR, with the numbers. A run where `main` itself has most frames over 25 ms was throttled: run it again with nothing else building. A change to what is drawn on the Shelf or in the Opening also shows many first visits, `pnpm frames:check --first-visits 24` (#421). CI never measures motion: its software WebGL draws a frame or two a second.
- [ ] In a fragment shader, read textures before any branch that differs between neighbouring pixels (on the Page or on the Board): a read only part of a 2×2 pixel block makes has no mip level to go by and draws a blurred line along the edge, the spine included (#187).
- [ ] The Switch's static face and the curl must draw a Book to the same pixel, or the change shows when the curl takes over (#187): both place it with `fitPage` (a Spread an even number of px wide), both stretch a Page of the Page's shape (`fillsPage`), the curl crops on whole CSS px as the browser places an `object-fit` image, and the site passes the Book's own `aspect` to `PageCurl`, never the loaded copy's. A cube face at rest lies flat (`data-rest`): a 3D layer is resampled even facing front. Check by freezing the settled face and diffing it against the live Book in a production build at DPR 2.

**Browsers and platform**
- [ ] `ResizeObserverEntry.devicePixelContentBoxSize` does not exist in Safari — fall back to `contentRect × devicePixelRatio` ([caniuse](https://caniuse.com/mdn-api_resizeobserverentry_devicepixelcontentboxsize)).
- [ ] The viewer is a client component, loaded by a dynamic `import()` in an effect from a client wrapper (see the App Router item above, #209).
- [ ] React Strict Mode mounts effects twice: cleanup must call `renderer.dispose()` and release geometry, material, textures, observers and listeners.
- [ ] Railway's filesystem is ephemeral: write nothing to disk in production.
- [ ] R2: presigned URLs work only on the S3 endpoint, not on a custom domain; no POST forms; `r2.dev` is for development only ([R2](https://developers.cloudflare.com/r2/api/s3/presigned-urls/), [public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)).
- [ ] CI e2e (#168, #193): every PR and `main` run the whole suite once; no re-runs. Turbo skips e2e when only Markdown, unit tests or the site icons changed (`inputs` in `turbo.json`, read by `--affected` through `futureFlags.affectedUsingTaskInputs`); a file the browser can see never goes into those exclusions. An e2e test checks something a Visitor or the Owner would notice that no unit test can (#193); a test that only saves screenshots for a PR is tagged `@screenshots` and skipped on CI. It asserts no duration, only order and settled states, and the suite stays under 8 minutes on CI, as the same tests take 4.4 to 7.2 depending on the machine GitHub assigns (ADR-0009).

## Architecture

### Data

The manifest schema in `features/books` is the source of truth for the shape of `draft.json` and `published.json`; the code is the source of truth for routes and files (packages per ADR-0001).

Privacy invariant (ADR-0004): `pages.length ≤ 2 × previewCount`, as every Book is a Spread (#289). The schema rejects anything beyond that, and the seed fails if the public store holds a file the published document does not reference.

### Languages (languages session, 2026-12-01)

| Topic | Decision |
|---|---|
| URLs | Always prefixed: `/ru/`, `/be/`, `/pl/`, `/en/` (next-intl `localePrefix: 'always'`). One ASCII slug per Book, shared by all languages. Bare `/` → 307 to the negotiated language. Every Screen emits `hreflang` alternates; the sitemap lists all four. |
| First visit | First exact match of `Accept-Language` against ru/be/pl/en, else en; no mapping of neighbouring languages (`uk` → en). A switcher choice is remembered in a first-party language cookie (strictly necessary, no consent banner) and beats `Accept-Language`. A prefixed URL is never redirected. |
| Book language vs Site language | The printed Title is always in the Book language and is the only title on the Shelf and the Cover; the Book screen adds the Translated title when one exists, and a line such as "In Belarusian" in the Site language. Description, alt text and the End card follow the Site language (ADR-0005). |
| Fallback for Owner text | Site language → en → the Book language (text not tied to a Book: ru → be). Never render empty while any language has text. Text shown in a language other than the Site language carries its own `lang` attribute. |
| Built-in labels | One dictionary per Site language in the repo, ICU messages (plural forms for ru/be/pl, no string concatenation). CI fails on a key missing in any dictionary. The agent drafts all four; be and ru reviewed by an Owner, pl by a fluent reader; an unreviewed dictionary is marked draft and its language is hidden from the switcher. |
| Labels of any length | No fixed width or height on anything holding text; buttons size to content. Ellipsis only on Shelf titles, with the full Title in `aria-label`. Animations never measure text. A dev-only pseudo-language (~50% longer, bracketed) in the site and Storybook; Playwright screenshots of every Screen in all four Site languages plus the pseudo-language, at phone and desktop width. |
| Errors | All visitor and Edit mode errors follow the Site language. Route Handlers return codes only (`{ error: 'conflict' }`); the client maps codes to messages. `not-found` and `error` live under `[locale]`; `global-error` and unprefixed 404s use en. |
| Switcher | Endonyms (Русский, Беларуская, Polski, English), no flags. Keeps the Screen, the Book and the current Page. On every Screen, including an open Book. A switch navigates nowhere (#188): the client swaps the messages (all four are loaded up front) and re-renders only the text; Owner text reaches the client in every language. The URL is replaced (`history.replaceState`), the language cookie and `<html lang>` follow, so a reload or a shared link opens in that language. Internal links keep the route's language, and the URL of any Screen they reach is put back in the chosen one: a `[locale]` navigation would rebuild every Screen. |
| Fonts | Must cover Cyrillic (incl. ў, і) and Polish Latin Extended in every weight used; a hard constraint for the design session. |
| Edit mode | Each piece of Owner text shows which Site languages are missing (`pl · en missing`); never blocks Publish. Editing UI in "Edit mode" under Decisions. |
| Naming | `locale` in code (next-intl, `[locale]`); "Site language" everywhere else. |

### Design (design session, 2026-12-01)

A size, shape or colour decision is checked against the real Books (`BOOKS_STORE`, `~/books-private`) before it is written here: "the Cover fills the board outline" missed that real Covers are ~2% wider (#198).

| Topic | Decision |
|---|---|
| Screens and routes | Home screen `/[locale]`, Book screen `/[locale]/books/[slug]`. A Switch, and a Site language switch, update the URL with `history.replaceState`, so Back returns to the home screen. The Books go round without end (owner request, 2026-12-23, #406; was: a spring bounce after the last Book): after the last comes the first, and before the first the last; the home screen is reached only through the back control. |
| Home screen | Fixed: only the language switcher, top right. Below it, in a fixed order: site title, intro text, Shelf (the Widgets; Owners edit their text, not their place, see "Edit mode"), under the Shelf, centred, the Podcasts link, and at the bottom the © line: one small grey line of Owner text per Site language naming the publisher and the author, seeded with placeholders until the Owners write it, hidden when empty (#151), then the publisher's Instagram link, "© … · Instagram ↗": the same in every Site language, in a new tab, its address `instagramUrl` in `site.json` like `podcastsUrl`; no address, no link (#394). The site title starts below the language switcher's row and the intro sits close under it. The site title shows as the publisher's logo (owner choice of three mockups, #408, 2026-12-23): `logo` in `site.json`, an SVG as a data URL, centred, ~180px wide on a desktop and ~140px on a phone; the title stays its text alternative and the tab's title, and the text itself in Edit mode or with no logo. It never scrolls vertically at a usual size; only where a Cover would be too small to use does it (#439, owner, 2026-12-24): in a window under 360 px tall, such as a laptop zoomed to 250% or more, a Cover is at least 120 px tall, elsewhere at least 64 px (very large text). No header or other footer (a legal-pages footer link arrives with phase 6). |
| Book screen | Fixed layout, the same for every Book, not Widget-arranged. Never scrolls on any device. Top bar inside the safe area: back to the Shelf (left), ⓘ and the language switcher (right). Below it, small: printed Title, Translated title, "In Belarusian". Middle: the Book, as large as fits. Bottom: ‹ › Turn buttons with "3 / 5". Right edge: Book dots. ⓘ opens the Book info (row below). On a phone (narrower than 40rem, or under 500 px tall: a phone on its side) and so on a laptop zoomed in until its window is as small, the public Book screen is the Book over one slim 44 px row, ‹ "3 / 5" › and the Book dots side by side (owner, 2026-12-24, #437; from #211 until then only the Book and the back arrow showed). Upright, the back arrow, ⓘ and the language switcher (its short code) are a row above, in height the Book has no use for; on its side the back arrow stands beside the Book and the other two at the row's right end. Nothing overlaps the Book. Only the Title rows are visually hidden, for screen readers; Turn also by swipe or tap and Switch by vertical swipe as everywhere. Desktop and the edit Book screen keep the full layout. |
| Book info (Edit mode feedback grill, 2026-12-03) | ⓘ on the Book screen or beside a Book on the Shelf opens the Book info, a box in the middle of the Screen over a veil in the site's colour through which the Book shows faded (owner, PR #262, 2026-12-03; was: over the whole Screen; a blur was tried and dropped: over the curl's WebGL it skipped frames on closing), on every device, public and in Edit mode: printed Title, Translated title (when there is one), "In Belarusian", description, set in Literata like a page of a printed book ("Quiet page", owner choice, #389, 2026-12-23; was: the system font, justified and hyphenated, #297): the Title rows centred, the Title 24px semibold, the Translated title 16px italic, the language 14px grey; 22px below them the description, 17px on 1.6 lines, in a centred column of at most 27rem with a straight left edge and no word split. Each line the Owner typed is a paragraph, every paragraph but the first indented 1.4em, no space between; in Edit mode it stays one field, set the same, lines as typed. The box is at most 31rem (496px) wide, so it fits that column with 32px beside it on each side, 24px on a phone (owner, #427, 2026-12-23; was: 40rem, 104px beside it). A long description scrolls inside the box. ✕ top right or Esc closes it. Built from `@books/ui`. In Edit mode only the description is edited there, and the Title shown is always the latest edit, as are the Book dots' spoken labels. Was: a sheet sliding up from the bottom, Book screen only. |
| Phone landscape | Viewport height < 500 px: Title rows hidden, a thin top bar, ‹ › buttons overlay the sides of the Book, the counter becomes a small overlay. |
| Shelf | Flat Cover thumbnails with a soft drop shadow, the printed Title on one line beneath (ellipsis), and after it a small grey ⓘ (a 44 px touch target) that opens the Book info; the Cover and the Title still open the Book (Edit mode feedback grill, 2026-12-03). The Title is 16px, 16px below the Cover, ⓘ 20px; its touch target covers neither the Cover nor the Title (owner, #428, 2026-12-23; was: 14px, 8px, 16px, the target 4px over the Cover). On a phone on its side, where a Cover is narrower than its Title, the Covers stand 92px apart so the Titles fit (#428). Order set by an Owner. Horizontal scroll with snap when the Books do not fit; no arrows. Only published Books. |
| Shelf size (design session 2, 2026-12-02, #65) | The Books are the home screen. Desktop: all three Covers in one row, as wide as fits, each up to ~60% of the window height. Phone: one Cover at a time, ~75% of the screen width, the next one peeking at the edge, horizontal swipe with snap; the scroller reaches both screen edges, so only the screen cuts a Cover (#411). Site title and intro stay plain and compact above; the home screen never scrolls vertically. |
| Page size (grill, 2026-12-03) | The three Books are all there will be, so nothing is built for Page sizes in general. The third Book has landscape Pages (w/h 1.28; the other two 0.79) and a Cover of w/h 1.22. Kept as they are: it is smaller on a phone and fills the width of a desktop; its Cover's shape is ~5% narrower than a Page's, but the closed Cover reaches the Board's edge, its image cropped ~1% top and bottom (owner choice, #295, 2026-12-04; was: the whole Cover image, #198, which left the Board showing past it as a strip); the Switch cube leaves a gap between faces of different heights, as phones already do; the Cover Turn of a wide Book swings briefly past the Title rows. Changed: the Book gets a Paper tint. On the Shelf a shorter Cover is centred vertically in the row (owner choice, manual test 2026-12-03, #255, undoing the bottom line from #245). |
| Paper tint (grill, 2026-12-03) | A Book whose Cover is mostly white blent into the site while it was white, Board included (the Board takes the Cover's colour, #208). Such a Book gets a Paper tint: a `book.json` setting, `#f4eee2` (light paper, chosen over `#faf6ef` and `#ede5d5`), that the seed multiplies into the Book's Web copies of the Cover, the Preview Pages, the Pastedown and the Back cover, the Shelf thumbnails included. The Originals are untouched, and the Board and the End card warm up by themselves through the tinted Cover. Only the third Book has one. |
| Shelf feel (#65) | Each Cover is drawn as an object: a thin spine edge, a soft shadow, slightly rounded hard-cover corners, the Board's raised edge lit from the top left (#422), fine linen on the spine band and the Joint beside the spine (#423, see "Book frame"). It lifts a little on hover (desktop) or press (phone). On the first load of the home screen the Covers rise in one after another, once. The Site title and the rest of the text come with them, not before: a blank page until the Covers can rise: their pictures are waited for 1 s at most (#384), their first drawing 2 s, both counted from the page's first frame on the screen (#395). No idle motion. Reduced motion: none of it moves. |
| End card look (#73, #424) | Not a Page: it is the inside of the printed Book's back cover, in the Board that frames the whole Book (see "Book frame"), ~3% on the three outer sides and none at the spine. Its background is the Print PDF's own **Pastedown**, the last Spread's right half, imported, tinted and copied as a Preview Page is, shaded along the spine (owner choice of three designs, "C", 2026-12-24; was: a drawn pattern in the Cover's colours, #392). It loads once an open Book lies still, after the Opening and its Cover Turn; until then the card shows its blur. The text (heading, line, note) and the button lie on a small copy of the Book's Cover in the middle: the Cover's tone, its cloth band along the spine (6.5% of the card's shorter side), rounded outer corners, a soft shadow; 80% of the card's width, 90% on a card under 24rem tall; text to the left, in PT Sans (see "Fonts"). Colours follow from the Cover's tone and band (`endCardColours`): the text white on a dark Cover, the band's colour deepened on a light one; the button the band's colour, moved only as far as it needs to stand 3:1 off the small cover in every state, its label at least 4.5:1. The small cover does not take the Board's raised edge, cloth or joint. The text grows with the Visitor's text size as far as the card has room. Portrait and landscape Books use the same rules. In a Spread the End card is the right Page; the left stays the last Sheet's whitened back. In a window under 360 px tall the card fills the Book's box, its text at the Visitor's size, and scrolls; scrolling it neither Turns nor Switches (#439). |
| Book frame (manual-test grill, 2026-12-02) | The Book is a hardcover object everywhere, not only at the End card: the Pastedown's board shows ~3% of the width on the three outer sides of every Page, Spread and the End card, none at the spine. The Cover is the front board, the same object as on the Shelf (#198, owner choice 2026-12-02): the whole image, nothing cropped, with the Shelf's rounded hardcover corners and spine edge; as tall as the board's outline and as wide as its image from the spine, so it reaches a little past the Pages' board on the outer side (~2%), and never short of the board's edge: the landscape Book's Cover, ~1% narrower, is widened to it and cropped top and bottom instead (owner choice, #295); turned, its back is the left board, as wide. The board's outer corners are rounded too. The Opening grows the Cover at that size, so nothing jumps when it lands. White Pages do not blend into the site. The Shelf's Cover objects stay as they are. The board takes the Cover's exact colours (owner choice, second manual test 2026-12-02, #208), so the Book reads as one hardcover object: its main colour (the Book tone, not muted or deepened), faint grain, and where the Cover has a band along its spine, as a printed hardcover's spine cloth, the board takes the band's colour as far from the spine as the band is wide on the Cover, either side of it. The seed finds the band (the left edge's colour, where it differs from the main colour and stops before half the Cover) and stores its colour and width with the Book; a Cover without one gives a board in one colour. The Board is lit from the top left (owner choices, grill 2026-12-23, #420): its outer sides and corners have a raised edge ~4.5 px wide, as on a puzzle piece, light at the top and left and dark at the bottom and right, a clear highlight but no gloss, strong enough to show on a dark Cover and fading out before the corners where the shade begins (owner choice, 2026-12-24), none at the spine; and the Pages and the End card drop a soft shadow on it (5 px blur, 18% black at their edge), which a closed Book has not. The spine band is fine linen (#423): uneven threads of 1 CSS px on every screen, one seamless tile of 64 by 64; a Cover without a band has none. Every Cover has a Joint, a soft dent 16 px wide on a ~490 px Cover, set as a share of the Cover's width so it clears lettering printed on the band. The same on the open Book, the closed Book and the Shelf's Covers. The light is the screen's, whichever side the spine is on. The curl and the CSS draw it from one definition (page-curl's `look.ts`; the CSS's `board.css` is made from it by `apps/site/scripts/board-look.mjs`, its images inside it: as files they came after a first visit's Covers were drawn, and the Opening froze), and the Shelf's rehearsal of the Opening draws the edge, the linen and the Joint too. |
| Cover Turn (manual-test grill, 2026-12-02) | The Cover Turns as a stiff board: it rotates flat about the spine, no curl. Pages keep the paper curl. The back Board Turns the same way, by the same angle (see "Closing the Book"). |
| Closing the Book (#425, 2026-12-24) | After the last Page the Book closes: from the End card one more Turn, by any way a Page Turns, closes it on its real **Back cover**, and the same ways open it again at the End card. The last Sheet is a stiff board like the Cover, the End card on its front and the Back cover on its back. Closed, the Back cover lies left of the spine, its own spine on the right, and the right side is empty: the closed Cover mirrored, its size by the Cover's rule (see "Book frame"). On a phone, one Page at a time, the Book moves over as it closes, so the Back cover lies where the closed Cover does. A step past it does nothing, like a step back from the Cover. The End card is the page's own text, not a picture, so CSS turns it by the same camera and angle as the canvas turns the Board round it; closed, it is hidden, so no key or press reaches its button. The Back cover loads after every Preview Page. A Book with no Back cover stored stops at its End card. |
| A closed Book is large (#426, 2026-12-24) | Closed, on its Cover or its Back cover, the Book is as high as the screen less a margin of 4% of the height (at least 16 px) inside the safe area, and centred; one wider than the screen is cut alike on both sides. As the Board Turns, the Book moves to its open size and place, by how far the Board is over, so a drag moves both and either can be reversed. The curl's camera zooms; the canvas keeps its size. The back arrow and ⓘ stay on top of the art; The Title rows, ‹ ›, the counter and dots fade where the Book covers them, but on a phone the row of ‹ ›, counter and dots stays, on a light plate over the art (#437). The Switch's cube turns at the open size and the Book grows once it settles. Under reduced motion the size changes at once. The Edit screen keeps the open size. |
| End card text (#73) | One text for all Books: a short note on how the Books were made, Owner text per Site language (edited in Edit mode like the site title, seeded until then), with one button in two parts (#424, 2026-12-24): the large one, "Write to us" with the contact address under it, is a `mailto:` link naming the Book; the small one, a copy icon, copies the address, as the link does nothing in a browser with no mail app to hand it to, and the page cannot tell (#407). The address then reads "Address copied" for 2 s; where the browser refuses the clipboard it is selected instead. Each part has its own name, focus ring and at least 44×44 px; a press on either never Turns or Switches. Without a contact address there is no button. Later "Buy". |
| Drag catch-up (#69) | A drag that starts away from the outer edge (outside the edge zone, `grabZone`) does not fold the Page at the grab point: the outer edge travels to the finger over ~0.2 s (a critically damped spring, no overshoot), then follows the finger exactly. A drag from the edge zone or a corner follows at once, as before. Mouse and touch behave the same. |
| Opening | A shared-element transition (View Transitions API) grows the Cover from the Shelf into the closed Book, then the Cover Turns once by itself and the first Page (or first Spread) shows (manual-test grill, 2026-12-02; was "no automatic first Turn"). Only after an Opening from the Shelf, and after every one: the Shelf always starts a Book over, whatever Page it was left on (#195, 2026-12-02). A direct visit to a Book URL lands on the closed Cover, and so does a Switch from a closed Book; a Switch from an open Book onto a closed one brings it already open: the cube shows its first Page (or first Spread) and no Sheet Turns after it (#390; was: its Cover Turned once the cube settled, #238). A Book closed on its Back cover counts as closed: the next one comes on its Cover (#425). A Switch that springs back leaves the other Book on its Cover. Under reduced motion the Book lands on the first Page. While the Cover (or any Sheet) Turns, the open Spread never shows ahead of it: the left side stays empty until the Cover lands there (#195). Reverse on going back, landing on the current Book's thumbnail. Crossfade under reduced motion. A direct visit to a Book URL has no Opening. |
| Switch | A cube rotating about a horizontal axis: follows the finger, past a threshold or a flick springs to the next face with slight overshoot, a short drag springs back. During the Switch both faces are static images in CSS 3D; the curl canvas resumes after settling. Order = Shelf order, endless: a step down from the last Book turns the cube on to the first, one up from the first to the last, never back through the Books between; a Book dot turns the way its Book lies on the Shelf (#406). With only one Book published the cube bounces. |
| Switch input | Phone: vertical swipe (`touch-action` is `pinch-zoom` on the whole Book screen, the viewer included, so two fingers zoom the page; zoomed in, one finger or the wheel moves the view, ‹ ›, the dots and keys still work, and swipes, drags and taps on the Book work again at normal size (#440, owner, 2026-12-24); a second finger lets a held Page or cube fall back; and a vertical wheel is cancelled anywhere on it, so the browser never pulls the layout, #391). Desktop: wheel/trackpad with a threshold, one gesture = one Switch, momentum ignored; a swipe made during the last one's momentum Switches again, by the same "new swipe" rule as Turns (`wheelStep` in `@books/page-curl/wheel`, #172), and a fast flick still speeding up past the threshold stays one swipe (#187); speed is the distance over the last 100 ms, not one event's delta, because Chromium delivers trackpad events merged and at uneven times (#196, tested on the owner's recorded flicks); ↑/↓ keys. Book dots on every device, also buttons, ≥ 44×44 pt. |
| Turn vs Switch | The axis locks after ~10 px: mostly horizontal = Turn, mostly vertical = Switch, no change mid-gesture. Horizontal trackpad swipe (`deltaX`) Turns, with the same threshold; a swipe made during the last one's momentum Turns again (momentum only decays, so a clear rise in `deltaX` speed starts a new swipe, #155). |
| Position memory | Switching away and back reopens a Book on the same Page (the End card and the closed Back cover too), in memory for the tab only; so does a language switch. A fresh visit to a Book URL starts at the Cover. Opening a Book from the Shelf always starts again from the beginning: the Opening, then the Cover Turns once to the first Page, whatever Page it was left on (owner decision 2026-12-02, #195; was: only after the End card). |
| Counter (manual-test grill, 2026-12-02) | The End card and the Back cover are counted as the last two steps (#425; was: the End card as the last): a Book with 4 faces reads "1 / 6" … "6 / 6". The ‹ › buttons stay on every step, › disabled on the Back cover. In a Spread the End card shares its step with the last left Page. Screen readers hear the End card's title instead of "Page 5 of 6", and "Back cover" at the end. |
| Podcasts link (manual-test grill, 2026-12-02) | A small, quiet text link under the Shelf on the home screen, centred, secondary grey, small size, e.g. "Podcasts ↗"; opens in a new tab; not on the Book screen. One URL for all Site languages, from the seed: `podcastsUrl` in an optional `site.json` next to the Book folders, so the real URL stays with the originals (#115); the link text is Owner text per Site language (Edit mode, like the intro), seeded with "Podcasts ↗" until then; no URL or an empty text hides the link (#156). |
| Loading | While a Book screen is open, the Cover and first Page (or first Spread) of the neighbouring Books prefetch, the first and last Book being neighbours (#406); a face not yet loaded shows the blur placeholder. The rest of a Book's Pages load after the Switch settles. |
| Fonts | System stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, …`): SF Pro, Segoe UI and Roboto cover Cyrillic (ў U+045E and і U+0456 are in the basic block) and Polish. Two web fonts, variable or in the weights used, self-hosted by `next/font`, never preloaded, so not on the Shelf's first visit nor in the Opening. The Book info (#389): Literata (SIL Open Font License 1.1, checked at github.com/googlefonts/literata), upright and italic; it loads when a pointer reaches ⓘ or presses it, and the box opens once it is in; after a second without it, in the system's serif for that opening, so no text changes font in sight. The End card (owner choice, #424, 2026-12-24; was Literata, #392): PT Sans, close to the printed Covers' own font, regular and bold (SIL Open Font License 1.1, checked at github.com/google/fonts, `ofl/ptsans`, 2026-12-24); it loads while an open Book lies still, after the Opening and its Cover Turn, and the live card, the still image and the cube's face take it together, only while no End card shows: a reader who gets there first sees the system font for that view. |
| Apple guidelines | Touch targets ≥ 44×44 pt; `viewport-fit=cover` + `env(safe-area-inset-*)`; text in `rem`; contrast ≥ 4.5:1; no Turn gestures starting within 20 px of the left edge on iOS (system back swipe); springs settle in ~0.3–0.5 s; reduced motion everywhere. No PWA. |
| Theme | Light only; no dark mode. The whole site's background is pink, `#ffd8dc` (owner choice, #393, 2026-12-23; was white): one colour, `--background` in `packages/ui`, which the edit bar and the veil behind the Book info take too, and the release's `/`. On it text is at least 4.5:1 (grey `#5f5f64`, links `#005ec4`) and controls at least 3:1 (the Book dots `#7c7c81`). The Book info box and the menus stay white, and the Pages keep their own colours. One focus ring on every control: 2px of `--ring` at its full colour, 2px off the edge, inside a menu's item and where the window would cut it (#436); on the End card's button in its label's colour, inside each part; text edited in place keeps its dashed line. |
| Components | Every UI building block (dropdown, dialog, sheet, button, tooltip, …) comes from shadcn/ui in `packages/ui`, restyled to the decisions above; features never hand-roll one (ADR-0006, 2026-12-01). |
| Sound and haptics | None (iOS Safari has no Vibration API). |

### Sign-in (sign-in session, 2026-12-01)

| Topic | Decision |
|---|---|
| Allow-list | Env var `OWNER_EMAILS` on Railway, comma-separated, lower-cased; never in the repo. Adding or removing an Owner = change it and redeploy. |
| Identity | The Google email, accepted only when the ID token's `email_verified` is true (it may arrive as the string `"true"`; normalise). `sub` is not used: it is unknown until a first sign-in. |
| Library | `openid-client` + `iron-session` in `features/auth`, about 100 lines of our own (ADR-0007). |
| Session | Stateless iron-session cookie holding `{ email, signedInAt }`; `Secure`, `HttpOnly`, `SameSite=Lax` (the OAuth callback is a cross-site redirect); 30 days from sign-in, not extended by activity. Every check re-reads the current Allow-list. Rotating the secret signs everyone out. No database. |
| Routes | `/[locale]/sign-in` is unlinked, `noindex`, not in the sitemap; Owners bookmark it. Callback at `/api/auth/callback`. Edit mode is its own tree under `/[locale]/edit/…`; public Screens never read the session and stay static. `proxy.ts` guards `/*/edit/**` with a cheap cookie check, and every Route Handler and Server Action checks `getOwner()` again (plus `Origin` in Route Handlers; the callback is exempt, a top-level GET from Google guarded by `state` and PKCE). A broken-off sign-in (expired, refused, `state` mismatch) lands on `/[locale]/sign-in/failed`. |
| Not on the Allow-list | No cookie is set; a plain "This account can't edit this site" message in the Site language, with a link home. Nothing is logged or stored. |
| Sign-out | A control in Edit mode; a Server Action clears the cookie and goes to the home screen in the current Site language. |
| `features/auth` API | `getOwner()` (the Owner's email or `null`, after the Allow-list check) and the sign-in, callback and sign-out handlers. `features/editor` never reads the cookie itself. |
| Google | Consent screen published "In production" with only `openid email profile`: no verification, no test-user list, so the env var is the only Allow-list. A second OAuth client with a `localhost` redirect for development. The one bypass is dev-server only: `?edit=1` seals a session for the first Allow-listed email, `?edit=0` signs out (#150); a production build drops it. Tests seal a session cookie with a test secret. |
| Audit trail | None; no Owner email is written into `draft.json` or `published.json`. |

### Edit mode (Edit mode session, 2026-12-01)

| Topic | Decision |
|---|---|
| When | After launch. The site goes live with the seeded Books and the fixed home layout; until Edit mode exists, a text change is a local seed. |
| Scope | Text only: site title and intro text, the Podcasts link text, the © line, the End card note, and per Book the printed Title, Translated titles and description. Not editable: published or draft, Book language, Shelf order, Preview count, Pages and page order, new Books; these come from the local import and seed (ADR-0008). No uploads, so no file handling in Edit mode. |
| Layout | The home layout is fixed: language switcher top right, then site title, intro text, Shelf, Podcasts link, © line. No grid, no graph paper, no moving or resizing. Later addition, only if an Owner asks to move something: press Edit, a dotted grid appears, a piece is dragged and snaps to a cell; desktop only, the phone keeps one stacked column; its own ticket. |
| Where | The same two Screens under `/[locale]/edit` and `/[locale]/edit/books/[slug]`, rendered from `draft.json`; public Screens render from `published.json`. Signing in lands on the edit home screen. Turning Pages and Switching work as on the public site. |
| Editing in place | One `EditableText` component for every editable piece: the text element itself becomes editable (`contenteditable="plaintext-only"`), so it keeps its font and box and nothing shifts. Plain text with paragraphs, no formatting; paste brings in no formatting. Faint dashed outline on hover, caret on tap; Esc or tapping outside ends the edit. The description is edited in the Book info; the printed Title only on the Book screen. Neighbouring fields stand far enough apart in Edit mode (at least 8 px) that their outlines never touch, in every edit form: home screen, the Book screen's Title rows, the Book info, the End card; the public Screens keep their spacing (Edit mode feedback grill, 2026-12-03). |
| Languages | Each piece is edited in the current Site language; the existing switcher changes it. An empty language shows the fallback faded as a CSS placeholder (`:empty::before`), so the field keeps its height. Missing markers in small grey text (`pl · en missing`), Edit mode only, never blocking Publish; none on the printed Title; a missing Translated title reads "no translation". |
| Saving | Autosave to `draft.json` when a field loses focus and after ~1 s without typing, through a Server Action that checks `getOwner()`, reads the draft, changes the one field and writes it back with `If-Match`. Status in the bar: "Saving…", "Saved", or an error. No Save button. |
| Publish | A Publish button copies `draft.json` to `published.json` and refreshes the public pages (`revalidateTag`); active only when the draft differs from the published document; no confirm. |
| Undo | No app-wide undo: the browser's own ⌘Z while typing in a field, and "Discard changes", which resets the draft to the published document behind one confirm. |
| Two Owners | Conditional writes (ADR-0003). A refused write shows "Someone else changed this page. Reload to see their changes" and keeps the Owner's text in the field. |
| Seeding after launch | The store owns the text, the seed owns the images: for a Book already in the store, the seed takes the Title, Translated titles and description from the store, `book.json` text only for a new Book; it replaces images and settings in both `published.json` and `draft.json`, keeping each one's text, and never touches the site title or intro (ADR-0008); the site-wide settings (the Podcasts and Instagram link URLs) come from `site.json` next to the Book folders, and a missing one removes them. |
| Edit bar (Edit mode feedback grill, 2026-12-03) | The edit Screens look like the public ones plus one strip across the top, built from `@books/ui`: full width, fixed inside the safe area, one 44 px button row tall with 0.25rem above and below it, in the site's background with no line under it, no fill or shadow (#293), light theme, no graph paper. Left: the back control (Book screen only), "Edit mode", then the save status, last, so a status of another length changes only the empty space and no button moves. Right, pinned to the edge: "Discard changes", Publish, ⓘ (Book screen only), the language switcher and an account menu (the Owner's email, "View site", "Sign out"). The home screen gets the same strip, so the site title starts below it; the public Screens keep their own top. On a phone one row: no "Edit mode" text, the status a dot (an error's text on a line under the strip), Discard in the account menu; labels too long for one row wrap it to a second, never cut. Shelf order stays out of Edit mode (drag and drop asked for and put off, 2026-12-03). |
| Sign-out | As in "Sign-in": a Server Action clears the cookie and goes to the public home screen in the current Site language; no warning, everything is autosaved. |
| Errors | Codes only (`conflict`, `unauthorized`, `failed`), mapped to messages in the Site language. A failed save keeps the text and shows "Try again" in the status; an expired session shows "You've been signed out" with a sign-in link. Nothing on screen is lost. |
| Site title and intro | Move from the dictionaries into the content documents, per Site language, with the same fallback as other Owner text. |
| End card note (#112, 2026-12-02) | Edited in place on the End card itself, on the edit Book screen (Turn to the end in Edit mode), with `EditableText` like the other pieces; one note for every Book, so an edit on any Book's End card shows on all of them. A cleared language shows the fallback faded and the missing markers in Edit mode; a note with no language left hides the line on the End card, as an empty `endNote` always did. |

### Image pipeline

| Step | Decision |
|---|---|
| Input | JPEG, PNG, TIFF, WebP |
| Sizes | long side 1024 / 2048 / 4096, no upscaling (the Book viewer's textures); the Cover also 256 and 512 px wide for the Shelf (`thumbs`, #63), and 768 when its 1024 copy is wider, as a landscape Cover's is (#290). A copy already in the store is not made again |
| Formats | AVIF + WebP. WebGL textures use WebP, `<picture>` uses AVIF with a WebP fallback (AVIF is supported by ~96.7%, [caniuse](https://caniuse.com/avif)) |
| Colour | converted to sRGB before export |
| Names | `<hash>-<w>.<ext>` (thumbnails `<hash>-<w>w.<ext>`), hash of the original's content; in production `Cache-Control: public, max-age=31536000, immutable` |
| Edges | a thin dark frame round a Page is painted over (#296), and so is a hair of white paper (at most 0.3 % of the short side) where the printed art stops short of the edge, with the art beside it; any other thin line of another colour along an edge is a warning from the seed that names the Page and the side (#410). The Original stays as it is |
| Blur | 16 px WebP, base64 in the manifest |
| Test stage | originals in `content/originals/<slug>/` (git-ignored) → `public/books/<slug>/` (in git) |
| Production | R2 `books-private` (originals, `published.json`, `draft.json`) → R2 `books-public` (Web copies only, on `files.<domain>`); see "Deploy" |

Sketch from the notes; the sharp API details were not checked against its documentation:

```ts
sharp.concurrency(1); sharp.cache(false);
const base = sharp(buf, { limitInputPixels: 50_000_000 }).rotate();
for (const s of [1024, 2048, 4096]) {
  const r = base.clone().resize({ width: s, height: s, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb');
  await r.clone().avif({ quality: 55 }).toFile(...);  // starting value
  await r.clone().webp({ quality: 88 }).toFile(...);  // starting value
}
```

### Deploy (deploy session, 2026-12-02)

| Topic | Decision |
|---|---|
| Buckets | `books-private`: `published.json`, `draft.json`, `originals/<slug>/…`. `books-public`: only `books/<slug>/<hash>-<w>.<ext>`, on the custom domain `files.<domain>`. |
| Image URLs | The manifest keeps paths (`/books/<slug>/…`). The site prefixes them with `PUBLIC_FILES_URL` when it renders, so browsers load Web copies straight from R2 through Cloudflare's cache and the host serves no images. Unset (development) = the site's own `/books/[...key]` route. |
| Store switch | One env var, `BOOKS_STORE`, for the site, the seeding command and `check-public`: a folder path = a local store; `r2` = the two buckets, with `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. R2 is reached over its S3 API with `aws4fetch`, not `@aws-sdk/client-s3`. |
| New Books before Publish | Book screens are built ahead of time, so the build reads `published.json` from R2 (the build needs the R2 env vars). Until Publish (phase 4) a seeded Book appears after a redeploy. |
| Domain | `gotopole.by`, not registered yet; the Owner registers it at Netim, auto-renew on plus a calendar reminder (.by has no grace period: a lapsed name goes to auction). DNS delegated to Cloudflare; Cloudflare Registrar does not sell .by. |
| Address | `https://gotopole.by` (no `www`); `www.gotopole.by` redirects there permanently, keeping the path. `SITE_URL` and the Google callback use the bare domain. The printed Books carry QR codes to `https://gotopole.by/pc/<slug>` (read from the Print PDFs, 2026-12-02); those URLs must keep working. Today the site would send them to `/<locale>/pc/<slug>` and a 404. Restoring the podcast link behind them: one Cloudflare redirect rule per printed path straight to that Book's podcast (or the podcast itself if there is no episode per Book), which wins over the site; no page of ours in between, nothing in the code (manual-test grill, 2026-12-02). The podcast URLs come from the Owner (see "Open questions"). |
| Cloudflare proxy | `gotopole.by` and `www` are proxied (orange cloud), SSL mode Full (strict): Cloudflare caches JS, CSS and fonts (less Railway egress) and runs the redirect rules. Railway issues its own certificate; if that fails behind the proxy, the proxy goes off for that record. `files.gotopole.by` is the public bucket's R2 custom domain. |
| Budget | Hosting at most $5/month; the domain and R2 (free tier, 10 GB) are on top. A cold start of a few seconds after a quiet spell is acceptable; about a minute is not. |
| Host | Railway Hobby ($5 flat, includes $5 of usage), one always-on service in EU West, serverless sleep off. Cloudflare Workers was checked locally on 2026-12-02 and rejected: the OpenNext build fits, but every page hung under Cache Components and sharp is pulled into the runtime; worth a recheck once OpenNext supports Cache Components. |
| Sitemap, robots | The sitemap lists the home screen and every published Book screen in all four Site languages, with `hreflang` alternates. robots allows everything but `/*/edit`, `/*/sign-in`, `/api`, and names the sitemap. |

### Viewer

**What is known about the original.** Apple documents one thing: for a single-sided page the front content partially shows through on the back, and with the spine in the middle pages must be double-sided ([Apple](https://developer.apple.com/documentation/uikit/uipageviewcontroller/isdoublesided.md)). There is no frame-by-frame analysis of the Curl geometry; every implementation is a reconstruction on a cone or a cylinder. Highlight, shadows and thresholds are design targets, tuned by eye.

Formulas and constants below are labelled individually. The remaining decisions in this section (gesture, shadows, texture selection, on-demand rendering) are design recommendations from the notes without a primary source unless a link is next to them.

**Shader or CPU (decided in the PoC).** A mesh is needed either way; the per-pixel bend of a single quad is rejected above. Option A, the default: the vertex shader bends the mesh on the GPU and the fragment shader paints the back face and the shadow. Option B, the fallback: `BufferGeometry` positions are recomputed in JavaScript every frame, with three.js built-in materials and lights. B is easier for someone who has not written GLSL, but the back face and the shadow under the page still need custom logic. The expectation that a few thousand vertices per frame will not slow a phone down is not verified — it is measured with the FPS counter in the PoC.

**Scene.** A transparent canvas (`alpha: true`) over the book area. MSAA (`antialias`) smooths the page silhouette below a 2× device pixel ratio; from 2× up it is off, since its resolve over the screen-sized canvas cost a drag about 30 % of its frame rate and the steps are too fine to see (#159); image sharpness comes from mipmaps and anisotropic filtering. Camera: a `PerspectiveCamera` with a narrow angle; the flat page coincides with the page's CSS rectangle, and the pointer is projected onto the page plane with a ray. Meshes: (1) the turning page — `PlaneGeometry` with 64×64 segments (starting value), `ShaderMaterial`, `side: DoubleSide`; (2) the page underneath — a flat quad with an analytic shadow; (3) in spread mode — a static left page. DOM sits under the canvas: `StaticBook` and `EndCard`.

**Deformation** — a cylinder with arc length preserved. The model is taken from Project Austin and flirble ([Microsoft](https://devblogs.microsoft.com/cppblog/project-austin-part-2-of-6-page-curling/), [flirble](https://blog.flirble.org/2010/10/08/the-anatomy-of-a-page-curl)); the vector form below is **the researcher's derivation, not from a source**. The page lies in the plane z = 0; the axis passes through `P0` with unit normal `n` in the page plane (pointing toward the lifted part), radius `R`. For a vertex `v`: `d = dot(v.xy − P0, n)`.

```glsl
// vertex
if (d <= 0.0)       { /* flat */ N = vec3(0,0,1); }
else if (d < PI*R)  { float t = d / R;
                      p.xy += (-d + R*sin(t)) * n;  p.z = R*(1.0 - cos(t));
                      N = vec3(-sin(t)*n, cos(t)); }
else                { p.xy += (-d - (d - PI*R)) * n;  p.z = 2.0*R;  N = vec3(0,0,-1); }
// fragment
vec3 c = gl_FrontFacing ? texture2D(uFront, vUv).rgb
       : (uHasBack ? texture2D(uBack, vec2(1.0 - vUv.x, vUv.y)).rgb
                   : mix(texture2D(uFront, vUv).rgb, vec3(1.0), uBackWhite));
c *= light(gl_FrontFacing ? N : -N, d);   // at rest the multiplier is exactly 1.0
gl_FragColor = vec4(c, 1.0);
#include <colorspace_fragment>
```

**Axis from the pointer** (the researcher's derivation based on ggcrunchy's relation for the "flattened" part, [ggcrunchy](https://ggcrunchy.github.io/projects/GeometryArticles/PageCurl.html)). `G` is the grab point on the page at `pointerdown`; `P` is the current pointer in the page plane.

```ts
n = normalize(G − P);  L = |G − P|;
D = L >= Math.PI*R ? (L + Math.PI*R) / 2 : R * solveTheta(L / R); // θ − sin θ = L/R, Newton's method
P0 = G − D * n;
```

As R → 0 this becomes a plain flat fold along the perpendicular bisector of G–P, so the grabbed point stays under the finger. The `L < πR` branch was written in ggcrunchy's notation in the note and is brought to one notation here; both branches were re-derived by hand while assembling this plan, and the unit test "the image of G coincides with P in xy" covers them.

**Parameters** (`packages/page-curl/src/core/config.ts`; these were the starting values, and the owner settled on the defaults in that file on 2026-12-02):

| Parameter | Start | Range from the notes |
|---|---|---|
| `R = clamp(k·L, Rmin, Rmax)` | k 0.15, Rmin 0.05·W, Rmax 0.15·W | 0.05–0.15 × page width |
| Mesh | 64 × 64 | 48–96 or 64–128 |
| Grab zone at the outer edge | 20% of width | 15–25% |
| Drag start threshold | 8 px | 6–10 px |
| Turn completes when | progress > 0.5 or velocity > 0.4 W/s | 0.3–0.5 W/s |
| Spring | ω 16 rad/s, ζ = 1 | 12–20 rad/s |
| Back face: share of white | 0.8 | 0.75–0.85 |
| Highlight (Blinn-Phong) | 0.1 | 0.05–0.15 |
| Self-shadow near θ ≈ π/2 | 15% | 10–20% |
| Shadow on the page below | `a·exp(−s/σ)`, σ ∝ R, a ∝ sin(lift) | — |
| DPR | `min(devicePixelRatio, 2)` | — |
| Camera FOV | 25° | not in the notes |

**Constraints.** `P` is clamped so the page does not tear off the spine: `|P − S| ≤ |G − S|` for both spine corners `S` (the note says "a circle of radius W", unsourced; the generalisation to an arbitrary `G` was made while assembling this plan — verify). Near the spine `R → Rmin`.

**Gesture.** Pointer Events; `setPointerCapture` on `pointerdown` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture)); `touch-action: pinch-zoom`, locking to horizontal when `|dx| > |dy|`; `pointercancel` → spring back. The position is written to a ref and uniforms are updated in rAF, with no React state. States: `idle → pressed → dragging → settling → idle`. A click anywhere on the Page (right Page or right half: forward; left: back; beside the Page: nothing, #155), arrow keys, PageUp/PageDown and back/forward buttons trigger a programmatic turn. Turning back starts from the left edge.

**On-demand rendering.** The rAF loop runs only while the pointer is down or the spring has not settled; an `IntersectionObserver` stops it when off-screen.

**Textures.** `need = page long side in CSS px × min(DPR, 2)`; take the smallest variant ≥ `need`, but no larger than `gl.getParameter(MAX_TEXTURE_SIZE)`; on phones the ceiling is 2048. When the Page grows past its copy (a resize, a rotation) the larger copy loads and replaces it once it is in; a smaller Page never loads a smaller copy. All preview textures (11 per book: the Cover and 10 Pages) load when the book opens, via `ImageBitmapLoader`. Mipmaps on, `LinearMipmapLinearFilter`, `anisotropy = renderer.capabilities.getMaxAnisotropy()` (the extension is present on 99.5% of devices, [web3dsurvey](https://web3dsurvey.com/webgl2/extensions/EXT_texture_filter_anisotropic)).

**Robustness.** `webglcontextlost` / `webglcontextrestored` handlers ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event)); on loss show `StaticBook`. `prefers-reduced-motion: reduce` → instant change or crossfade. No WebGL2 → `StaticBook` with buttons. `aria-live` announces the page number. Height uses `100dvh`/`svh`.

**Single page and spread are one mechanism.** Sequence: `faces = [cover, ...pages]`.

| | `single` | `spread` |
|---|---|---|
| Spine | left edge | middle |
| Sheet k | front `faces[k]` | front is the right page, back is the next left page |
| Back face | same texture, whitened (`uHasBack = false`) | its own texture (`uHasBack = true`) |
| Cover | first sheet | alone on the right; its back is `pages[0]` |
| Last preview sheet | `EndCard` under it | back whitened (the next left page is not public), `EndCard` on the right |

**End of preview.** No quad is drawn under the last sheet; the canvas is transparent and the DOM block `EndCard` shows through (text + contact link; later "buy"). The shadow is drawn on top with alpha. The next Turn is the back Board's (#425): the canvas draws its rim with a hole over the card, and `EndCard` gets a CSS transform from the same camera and angle; past edge-on the canvas draws the Back cover. Turning forward stops there. Of the Pages past the Preview no texture exists.

## Phases

### 0. Repository scaffold

- **Goal:** a repository ready to push to GitHub: workspace, pinned versions, checks.
- **Tasks:** `git init`; root `package.json` (`"private": true`, `"packageManager": "pnpm@12.21.0"`, `"engines": { "node": ">=24 <27" }`); `pnpm-workspace.yaml` with `poc`, `packages/*`, `apps/*`; `.nvmrc` = `24`; `.gitignore` (`node_modules`, `.next`, `dist`, `apps/site/content/originals/`); `tsconfig.base.json` (strict); TypeScript 6.0.3, ESLint 10.15.0 and typescript-eslint 8.73.0 at the root; `lint`, `typecheck`, `test` scripts in every package; `AGENTS.md` with the "Pitfalls" section; `README.md`; this document as `docs/plan.md`. `packages/page-curl` and `apps/site` are empty stubs with a `package.json` for now: Next.js is installed in phase 2.
- **Acceptance:** `pnpm install --frozen-lockfile && pnpm -r lint && pnpm -r typecheck` pass; `git check-ignore apps/site/content/originals/x` prints the path; after the first commit `git status` is clean.
- **Out of scope:** Next.js, the viewer, CI.

### 1. Page-curl PoC in `poc/`

- **Goal:** in the shortest time, a page where one book of a couple of pages can be turned with the mouse and with a finger, to find out whether it feels "like Books".
- **Stack:** `vite@8.3.8` + TypeScript + `three@0.187.0`, no React and no Next.js. Placeholder pages with a grid, a page number and small text are generated by a script into `poc/public/pages/`; 2–3 real scans can be dropped into the same folder.
- **Tasks:** scene and shader per the "Viewer" section; `curl/math.ts` — pure functions (`deformPoint`, `axisFromPointer`, `clampToSpine`), with the GLSL mirroring them; gesture and spring; `single` mode is required, `spread` is desirable (needed for the grill-me decision); a tuning panel made of plain `<input type="range">` controls: radius, cone, shadows, highlight, mesh density, spring, wireframe, FPS counter, export of values to JSON; run with `vite --host` to test from a phone over the local network.
- **Acceptance:**
  - Vitest: the image of `G` coincides with `P` in xy for `L ≥ πR` and `L < πR`; continuity at `d = 0` and `d = πR`; distances along `n` are preserved; as R → 0 the result equals a reflection across the perpendicular bisector.
  - Manual: desktop (mouse), iPhone (Safari) and Android (Chrome): 60 fps on the counter, the grabbed point does not slide out from under the finger, text at rest is sharp at DPR 2, releasing completes or returns the page.
  - A side-by-side comparison with Books in Curl mode is written to `poc/NOTES.md`: what matches, what does not, which parameter values were chosen.
- **Decisions the PoC must produce:** shader (A) or CPU (B); `single` or `spread`; whether the cone is needed; working parameter values.
- **Out of scope:** React wrapper, site, editor, image pipeline, deployment.

### Checkpoint: grill-me ✔ (2026-11-23)

Outcomes are in the Summary, `docs/adr/0001`–`0004` and `GLOSSARY.md`. The PoC decisions that need the iPhone comparison (shader A or CPU B, the cone, final parameters, closeness to Books) stay open; phase 2 moves the curl into a package with the current defaults and does not wait for them.

### 2. Feature packages and Turborepo ✔ (2026-11-23)

Done: `packages/page-curl` (framework-free `Viewer` + `PageCurl` React client component), `poc/` as a host of the package, `apps/site` Next.js shell with a dev-only `/lab/viewer` (removed, #383), Turborepo, lint boundaries. Deferred to phase 3, when there is something to put in them: `packages/ui`, the first `features/*` package, Storybook, Tailwind. Learned: Next 16.4 wants `partialPrefetching: true` next to `cacheComponents: true`; Next consumes the TypeScript-source workspace package through `transpilePackages`.


- Restructure the workspace per ADR-0001: `apps/site` (thin Next.js shell), `features/*`, `packages/page-curl`, `packages/ui`; Turborepo tasks for build, lint, typecheck, test, storybook; a lint rule that forbids importing another package's internals.
- Move `poc/src/curl/*`, textures and config into `packages/page-curl` (core without React plus a React wrapper); rename to the glossary's vocabulary (Page, Sheet, Spread, Turn); `poc/` imports from the package and stays the playground.
- Acceptance: `pnpm turbo run lint typecheck test` passes from a clean clone; a deliberate cross-package internal import fails lint; the PoC still runs from the package.

### 3. Public site, deployed (provisional)

- Home screen with the Shelf, Book screen with the viewer and the End card (e-mail button; buy button behind the flag), the four Site languages per "Languages" (prefixed routes, negotiation, dictionaries with the missing-key check, the pseudo-language screenshots), content read from `published.json` in R2, the local seeding command for the first Books, deployment to Railway.
- Keeps the old phase 2 and 4 checks that still apply: Playwright drag past the middle → next Page, short drag → no change, arrow keys, End card after the last Preview Page, reduced motion, context loss, three only in the viewer's lazy chunk, sitemap and robots.

### 4. Sign-in and Edit mode (sign-in settled and built 2026-12-01; Edit mode settled 2026-12-01)

- After launch. Google sign-in for Owners on the Allow-list, per "Sign-in" under Decisions and ADR-0007 (done, #24). Edit mode per "Edit mode" under Decisions: site title and intro move into the content documents; the seed keeps store text and writes the draft too; draft-backed edit Screens; `EditableText` in place with missing markers; autosave with conditional writes; Publish and Discard; the edit bar with sign-out; error codes mapped to messages. No grid, no uploads, no settings.

### 5. Switch, Opening and polish (provisional)

- The Switch between Books, the Opening from the Shelf, the Apple-guideline checklist; all per "Design" under Decisions.

### 6. Shop stubs on (when wanted)

- `buyUrl` and the feature flag go live with a Stripe Payment Link; legal pages per the Poland launch checklist first.

## Open questions

Resolved in the grill-me session (2026-11-23): single/spread (one Page on phones, a Spread on wide screens, per-Book override); what the Preview is (Cover + 2 Pages by default, set per Book); scans (one image per Page); languages (ru, be, pl, en; fallback en); showcase vs shop (showcase now, shop stubs from day one); editor in production (yes, Owners only); EndCard (e-mail button now, buy later); turning back and buttons (gesture + buttons + keys); fate of the PoC (stayed as the playground; removed 2026-12-02, issue #1); block types (now Widgets, in fixed places). Languages session (2026-12-01): routing, Book language vs Site language, fallback, long labels, localised errors; see "Languages" under Decisions and ADR-0005. Design session (2026-12-01): home screen, Shelf, Book screen, Opening, Switch, fonts, Apple guidelines, dark mode, sound and haptics; see "Design" under Decisions. Sign-in session (2026-12-01): Google sign-in, Allow-list, sessions, no database; see "Sign-in" under Decisions and ADR-0007. Edit mode session (2026-12-01): after launch, text only, edited in place on draft-backed Screens, autosave and Publish, no grid, no uploads; see "Edit mode" under Decisions and ADR-0008.

Still open:

| Topic | Decided in |
|---|---|
| ~~Shader (A) or CPU (B); cone; final curl parameters; how close to Books~~ | resolved 2026-12-02: the owner settled on the current defaults, the shader option and the parameters as they are in `packages/page-curl/src/core/config.ts`; the PoC was removed (issue #1) |
| ~~Auth library, Google, allow-list, sessions; whether a database is needed~~ | resolved 2026-12-01 in the sign-in session: openid-client + iron-session, no database (ADR-0007) |
| ~~Routing, layouts for labels of any length, localised errors~~ | resolved 2026-12-01 in the languages session |
| ~~Home screen, Book-to-Book flip, Apple guidelines~~ | resolved 2026-12-01 in the design session |
| ~~Graph-paper look of Edit mode; Widget types, grid and snapping, undo depth~~ | resolved 2026-12-01 in the Edit mode session: no graph paper, fixed home layout, no grid, no app-wide undo |
| Page aspect ratios of the three Books | taken from the scans when they arrive |
| Podcasts behind the printed QR paths | URLs received 2026-12-02 and kept outside the repo; the Podcasts link goes to the publisher's podcast profile (its URL goes into `site.json` next to the Book folders, #156). Each `/pc/<slug>` leads to that Book's episodes: one episode = a redirect to it, several = a list. A Book's back-cover QR may carry another Book's path; the target follows the path, not the Book. Open: whether the author still has the podcast account. Yes = the lists are playlists there and every path is a Cloudflare redirect, no code. No = a plain page of ours at `/pc/<slug>` with the episode links, taken from the private content, never the repo. |
| ~~Domain name~~ | resolved 2026-12-02 in the deploy session: `gotopole.by` (see "Deploy") |
| ~~Sound and haptics~~ | resolved 2026-12-01: none |
| ~~Package name and licence for `page-curl`~~ | resolved 2026-12-01: MIT for the whole repo; `page-curl` stays a workspace package and is not published to npm |

## Not verified

| What | Status | How to verify |
|---|---|---|
| Geometry of Apple's Curl | No primary analysis; the path to the setting in current iOS is unconfirmed | Screen recording of an iPhone, frame-by-frame comparison |
| Vector form of the cylinder, axis from the pointer, the `L < πR` branch | The researcher's derivation; re-derived by hand while assembling the plan | Unit tests in phase 1 |
| Spine constraint | Unsourced | Visually on a Book screen |
| Every value in the parameter table | Heuristics; the owner settled on the defaults by eye on 2026-12-02 | Settled |
| Hong/Card/Chen cone formulas | Via a blog's transcription; status of PARC patents unknown | Not used |
| three size ≈ 133 kB gzip | The researcher's own measurement | `pnpm build` report |
| `preventDefault()` in `webglcontextlost`; MSAA on iOS; `createImageBitmap` option support in Safari | Unconfirmed | Context-loss test, a real iPhone |
| Pixel-ratio behaviour in r187 | One line from the release notes only | Resize at DPR 2–3 |
| Server/client component rules; `ssr: false` only in a Client Component; `output: 'standalone'`; Metadata API names; `next/font`; `next/root-params`; `placeholder="blur"` in `next/image` | Not re-checked in this session | Next 16.4 documentation, `pnpm build` |
| Proxy request-body limit (`proxyClientMaxBodySize`, presumably 10 MB) | Unconfirmed | Upload a 30 MB TIFF in phase 3 |
| Changes in Next 16.1–16.3 | Not read | Upgrade guide |
| Exact Node patch; Node 24/26 in Railway's builder; whether Hobby services sleep | Not checked | nodejs.org, first deploy |
| Railway cost ≈ $5/month | Estimated from unit prices; Next's memory use was not measured | First month's bill |
| sharp API (`rotate`, `fit: 'inside'`, `toColourspace`, `limitInputPixels`), memory on a 30 MB TIFF | From memory | sharp documentation, phase 3 tests |
| R2: conditional writes (`If-Match`) on PUT; Cloudflare Access details | Unconfirmed | R2 documentation before Edit mode |
| Canvas screenshot practice in Playwright; GitHub Actions versions | Not checked | playwright.dev |
| Date of the web3dsurvey statistics | Not stated | The site |
| Stripe: fees; message for non-allowed countries; product image display; turning off Adaptive Pricing | Fees were read through a summarised page; the rest was not found | stripe.com/pl/pricing, sandbox |
| CPU deformation (option B) on phones | Expectation without measurement | FPS counter in the PoC |
| View Transitions with App Router navigation (#11) | Read in Next 16.4.6's bundled guide (`next/dist/docs/01-app/02-guides/view-transitions.md`, 2026-12-02): React 19.3's `<ViewTransition>` from `react`, no config flag; a navigation is a transition, so a `name` shared by the old and new Screen morphs, but only when the new Screen renders in the navigation's commit (prefetched or static); `default="none"` with an explicit `share` keeps unrelated transitions still; `transitionTypes` on `<Link>` since 16.2, absent on browser Back (the shared morph still runs); no browser support = plain navigation. React waits for `<img>` inside a `<ViewTransition>` (timeout ~0.5 s) before the snapshot. Safari's behaviour not checked | The Opening e2e in Chromium; Safari on a real iPhone |
| Consuming a workspace package in Next 16.4 (`transpilePackages` or building the package) | Not checked | Next documentation, `pnpm -r build` in phase 2 |

## Sources

**Page turn and Apple**
- https://developer.apple.com/documentation/uikit/uipageviewcontroller/isdoublesided.md
- https://www.macrumors.com/2023/02/28/ios-16-4-apple-books-page-turning-animation
- https://devblogs.microsoft.com/cppblog/project-austin-part-2-of-6-page-curling/
- https://blog.flirble.org/2010/10/08/the-anatomy-of-a-page-curl
- https://ggcrunchy.github.io/projects/GeometryArticles/PageCurl.html
- https://raw.githubusercontent.com/gl-transitions/gl-transitions/master/transitions/InvertedPageCurl.glsl
- https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture

**Page-turn libraries (rejected)**
- https://registry.npmjs.org/page-flip · https://registry.npmjs.org/react-pageflip
- https://github.com/blasten/turn.js · https://registry.npmjs.org/3d-flip-book
- https://real3dflipbook.com/ · https://registry.npmjs.org/@gfazioli%2Fmantine-book
- https://raw.githubusercontent.com/wass08/r3f-animated-book-slider-final/main/src/components/Book.jsx

**three.js and WebGL**
- https://registry.npmjs.org/three · https://github.com/mrdoob/three.js/releases/tag/r187
- https://threejs.org/manual/en/webgpurenderer · https://threejs.org/manual/en/color-management.html
- https://threejs.org/docs/pages/ImageBitmapLoader.html
- https://caniuse.com/webgl2 · https://caniuse.com/webgpu · https://caniuse.com/avif
- https://caniuse.com/mdn-api_resizeobserverentry_devicepixelcontentboxsize
- https://web3dsurvey.com/webgl2/parameters/MAX_TEXTURE_SIZE
- https://web3dsurvey.com/webgl2/extensions/EXT_texture_filter_anisotropic
- https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event
- https://registry.npmjs.org/@react-three/fiber

**Framework and tooling**
- https://registry.npmjs.org/next · https://nextjs.org/blog/next-16 · https://nextjs.org/blog/next-16-4
- https://nextjs.org/docs/app/api-reference/functions/revalidateTag
- https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions
- https://registry.npmjs.org/react · https://registry.npmjs.org/@types/react
- https://raw.githubusercontent.com/nodejs/Release/main/schedule.json
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ · https://registry.npmjs.org/typescript-eslint
- https://tailwindcss.com/docs/installation/framework-guides/nextjs
- https://registry.npmjs.org/next-intl · https://next-intl.dev/docs/routing/setup
- https://registry.npmjs.org/pnpm · https://registry.npmjs.org/eslint · https://registry.npmjs.org/vitest · https://registry.npmjs.org/@playwright/test
- https://registry.npmjs.org/vite

**Images, editor, storage, auth**
- https://sharp.pixelplumbing.com/install/ · https://registry.npmjs.org/sharp
- https://registry.npmjs.org/iron-session
- https://registry.npmjs.org/next-auth · https://authjs.dev/getting-started/migrating-to-v5
- https://registry.npmjs.org/prisma
- https://developers.cloudflare.com/r2/pricing/ · https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- https://developers.cloudflare.com/r2/buckets/public-buckets/
- https://developers.cloudflare.com/workers/platform/limits/
- https://www.cloudflare.com/plans/sase-zero-trust.md

**Hosting**
- https://railway.com/pricing · https://docs.railway.com/reference/regions · https://docs.railway.com/storage-buckets
- https://vercel.com/legal/terms

**Stripe**
- https://docs.stripe.com/payment-links/customize · https://docs.stripe.com/payment-links/buy-button
- https://docs.stripe.com/payments/during-payment/charge-shipping.md?ui=full-page
- https://docs.stripe.com/payments/blik · https://docs.stripe.com/payments/p24
