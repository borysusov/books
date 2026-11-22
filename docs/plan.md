# Plan: three-book site with an Apple Books–style page curl

Status as of 2026-11-22. This is an implementation plan for a coding agent. Versions, prices and limits come only from research notes with links; anything derived by us (formula derivations, starting constants) is labelled as such.

## Summary

- **Order of work:** (0) repository scaffold → (1) page-curl prototype in `poc/` → **grill-me session** on the open questions → (2+) the full project. Phases 0 and 1 are specified for immediate execution; phases after grill-me are provisional.
- **Repository:** a pnpm workspace with three parts: `poc/` (Vite, prototype), `packages/page-curl` (the page-turn component with no dependency on the site; published to npm later), `apps/site` (Next.js).
- **Site stack:** Next.js 16.4.6 (App Router) + React 19.3.1 + TypeScript 6.0.3 + Tailwind 4.3.5, Node 24 LTS, pnpm 12.21.0.
- **Page turn:** a custom viewer on three.js r187 (`WebGLRenderer` + `ShaderMaterial`, WebGL2). The page is a mesh; the cylinder bend is computed in the vertex shader; the curl axis is derived from the grab point and the pointer position. Ready-made flipbook libraries do not give this kind of pointer-following bend.
- **Editor:** an in-place edit mode on the site itself ("like Notion, but simpler"): an Edit button, blocks get outlined, they can be added, moved and resized on a grid, images are dropped into a block. Test stage is local only (`NODE_ENV=development`); publishing is commit + redeploy.
- **Content:** `content/books.json` and `content/site.json` plus derivatives cut with sharp (1024/2048/4096, AVIF + WebP). No database.
- **Privacy:** public derivatives are created only for the cover and the preview pages. Originals never reach `public/` or git.
- **Hosting:** Railway (EU West, Amsterdam). Editor in production (R2 + iron-session), purchase (`buyUrl` field, Stripe Payment Link) and publishing the component are optional phases 6–8.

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
| three + @types/three | 0.187.0 (r187) | `WebGLRenderer` is the recommended path for pure WebGL2; three's minor releases are breaking | [npm](https://registry.npmjs.org/three), [manual](https://threejs.org/manual/en/webgpurenderer) |
| vite | 8.3.8 | For `poc/` only: the shortest path to a page with three and no Next.js | [npm](https://registry.npmjs.org/vite) |
| sharp | 0.35.5 | Cutting derivatives; prebuilt binaries read TIFF | [sharp](https://sharp.pixelplumbing.com/install/) |
| eslint / eslint-config-next / typescript-eslint | 10.15.0 / 16.4.6 / 8.73.0 | Flat config; what create-next-app installs | [npm](https://registry.npmjs.org/eslint) |
| vitest | 5.1.1 | Unit tests for the maths and the pipeline | [npm](https://registry.npmjs.org/vitest) |
| @playwright/test | 1.65.1 | E2E: dragging on the canvas, screenshots | [npm](https://registry.npmjs.org/@playwright/test) |
| react-grid-layout | 2.2.3 | Phase 3: dragging and resizing blocks on a grid; the 2.x line is React 18+, TypeScript, with a headless `useGridLayout` hook. React 19 compatibility is not confirmed | [ecosyste.ms](https://packages.ecosyste.ms/api/v1/registries/npmjs.org/packages/react-grid-layout), [socket.dev](https://socket.dev/npm/package/react-grid-layout/overview/2.0.0) |
| react-dropzone | 20.2.1 | Phase 3: dropping files into a block | [npm](https://registry.npmjs.org/react-dropzone) |
| @dnd-kit/core + @dnd-kit/sortable | 6.3.1 + 10.0.0 | Phase 3: page order inside a book; fallback for the grid. The old stable API, not `@dnd-kit/react` 0.5.3 | [npm](https://registry.npmjs.org/@dnd-kit/core) |
| next-intl | 4.15.3 | Phase 4: peer `next ^16`, `proxy.ts` | [npm](https://registry.npmjs.org/next-intl) |
| @aws-sdk/client-s3 + s3-request-presigner | 3.1175.0 | Phase 6: presigned PUT to R2 (alternative: aws4fetch 1.0.20) | [R2 docs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) |
| iron-session | 9.1.0 | Phase 6: encrypted httpOnly cookie | [npm](https://registry.npmjs.org/iron-session) |
| file-type | 22.3.0 | Phase 6: magic-byte check; ESM-only | [npm](https://registry.npmjs.org/file-type) |

zod is needed for the manifest schema, but the notes have no version for it — see "Not verified".

### Rejected

| What | Why | Source |
|---|---|---|
| WebGPU / `WebGPURenderer` | Marked experimental; `ShaderMaterial` and `onBeforeCompile` do not work in it (TSL required). WebGPU reach ~88.6% versus ~97.3% for WebGL2 | [manual](https://threejs.org/manual/en/webgpurenderer), [caniuse](https://caniuse.com/webgpu), [caniuse](https://caniuse.com/webgl2) |
| react-three-fiber 9.8.2 | An extra layer for one imperative page; peer `react <19.4` ties React upgrades to it | [npm](https://registry.npmjs.org/@react-three/fiber) |
| Ready-made flipbook libraries | `page-flip` 2.0.7 and `react-pageflip` 2.0.3 were last released in 2021; turn.js v3 is jQuery with a non-commercial licence; `3d-flip-book` is GPL-2.0, 2020; Real3D/DearFlip are paid PDF viewers; the Wawa R3F book turns on click, no drag; Mantine Book requires Mantine 9 | [page-flip](https://registry.npmjs.org/page-flip), [turn.js](https://github.com/blasten/turn.js), [3d-flip-book](https://registry.npmjs.org/3d-flip-book), [Real3D](https://real3dflipbook.com/), [Book.jsx](https://raw.githubusercontent.com/wass08/r3f-animated-book-slider-final/main/src/components/Book.jsx), [Mantine Book](https://registry.npmjs.org/@gfazioli%2Fmantine-book) |
| Fragment-only curl (single quad) | No real silhouette or perspective, hand-made edge antialiasing, awkward touch inversion (inference in the notes) | [gl-transitions](https://raw.githubusercontent.com/gl-transitions/gl-transitions/master/transitions/InvertedPageCurl.glsl) |
| Vercel Hobby | Terms allow personal/non-commercial use only | [Vercel terms](https://vercel.com/legal/terms) |
| Cloudflare Workers for image processing | sharp does not run there: its Wasm build needs multi-threaded Wasm, an isolate has 128 MB | [sharp](https://sharp.pixelplumbing.com/install/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Auth.js (next-auth) | `latest` = v4 (4.24.15), v5 is still beta; the project moved under Better Auth | [npm](https://registry.npmjs.org/next-auth), [authjs.dev](https://authjs.dev/getting-started/migrating-to-v5) |
| Database, CMS | A JSON manifest is enough for 3 books; a CMS gets in the way of live preview in our own viewer (inference in the notes) | — |
| KTX2/Basis (GPU texture compression) | Block artefacts on fine lines and text; with 4–8 textures in memory the saving is not needed (inference in the notes, not tested) | — |
| TypeScript 7.0.2 | Native port without a compiler API; typescript-eslint does not accept it | [TS 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) |
| Railway Bucket for public images | Public buckets are not supported | [Railway](https://docs.railway.com/storage-buckets) |
| Turborepo | Not needed for three packages; plain pnpm workspaces are enough (version not researched) | — |

### Conflicts between research notes, and how they were resolved

Rule: when notes disagree, the more specific finding from a primary source wins.

1. **Storage.** One note recommended a Railway Bucket; another found in Railway's docs that buckets cannot be public. Decision: test stage — originals in git-ignored `content/originals/`, derivatives in `public/books/` (committed); production — Cloudflare R2: a private bucket for originals, a public bucket on a custom domain for derivatives; the app runs on Railway.
2. **Derivative size.** One place resizes by width, another by the long side. We use the long side: 19% of Android devices have `MAX_TEXTURE_SIZE` below 8191, so the safe ceiling is 4096 ([web3dsurvey](https://web3dsurvey.com/webgl2/parameters/MAX_TEXTURE_SIZE)).
3. **Node.** The notes allow 24 and 26. We take 24; Railway's builder support for 24/26 was not checked.
4. **Mesh density** (48–96 versus 64–128) and **WebP quality** (80 versus 85–90) are starting values; see `config.ts` below.

## Pitfalls for the coding agent

Copy this section into `AGENTS.md`.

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

## Architecture

### Routes and files

```
pnpm-workspace.yaml · package.json · tsconfig.base.json · AGENTS.md · docs/plan.md
poc/                                   # phase 1: Vite + three, no React
  index.html · src/main.ts · src/panel.ts · src/config.ts
  src/curl/{math,shaders,gesture,spring}.ts · src/textures.ts
  public/pages/ · tests/curl.test.ts · NOTES.md
packages/page-curl/                    # phase 2: core + React wrapper, zero imports from apps/site
  src/core/{math,shaders,gesture,spring,textures,config}.ts
  src/react/{PageCurl,PageCurlCanvas,StaticBook}.tsx
  tests/curl.test.ts
apps/site/                             # phases 2–5: Next.js
  src/app/[locale]/layout.tsx · page.tsx            # home: blocks from content/site.json
  src/app/[locale]/books/[slug]/page.tsx            # book + viewer
  src/app/[locale]/contact/page.tsx
  src/app/lab/viewer/page.tsx                       # dev-only
  src/app/api/edit/{upload,layout,book,delete}/route.ts   # dev-only in the test stage
  src/app/sitemap.ts · robots.ts
  src/blocks/{BookBlock,TextBlock,ImageBlock,registry}.tsx
  src/editor/{EditModeProvider,Toolbar,BlockChrome,BookSettings}.tsx   # dynamic import, dev only
  src/viewer/{BookViewer,EndCard}.tsx               # wrapper around the package: dynamic ssr:false, fallback
  src/content/{schema,load}.ts                      # zod schema, getBooks(), getSiteLayout()
  src/images/{processImage,storage}.ts              # storage: put/get/list; fs → later R2
  src/i18n/{routing,navigation,request}.ts · src/proxy.ts
  content/books.json · content/site.json · content/originals/ (in .gitignore)
  public/books/<slug>/<hash>-<w>.{avif,webp}
  scripts/{process-images,check-public}.ts
```

### Data

```ts
type Locale = 'ru' | 'be' | 'pl' | 'en';
type L10n = Partial<Record<Locale, string>>;
type Variant = { w: number; h: number; avif: string; webp: string };
type PageImage = { id: string; hash: string; w: number; h: number;
  variants: Variant[]; blurDataURL: string; alt?: L10n;
  originalKey?: string };            // editor only, never sent to visitors
type Book = { id: string; slug: string; status: 'draft' | 'published';
  layout: 'single' | 'spread'; title: L10n; description: L10n;
  cover: PageImage; pages: PageImage[];   // array order = page order
  previewCount: number; updatedAt: string;
  buyUrl?: string };                 // extension point (phase 7), unset by default
type Manifest = { version: number; books: Book[] };          // content/books.json

type Block = { id: string; type: 'book' | 'text' | 'image';
  x: number; y: number; w: number; h: number;   // in grid cells
  props: Record<string, unknown> };  // book: { bookId }; text: { text: L10n }; image: { image: PageImage }
type SiteLayout = { version: number; columns: number; blocks: Block[] };   // content/site.json
```

```json
{ "version": 1, "books": [{
  "id": "b1", "slug": "book-1", "status": "draft", "layout": "single",
  "title": { "ru": "Название" }, "description": { "ru": "Описание" },
  "cover": { "id": "c0", "hash": "3fa9c1d2", "w": 2896, "h": 4096,
    "variants": [
      { "w": 724,  "h": 1024, "avif": "/books/book-1/3fa9c1d2-1024.avif", "webp": "/books/book-1/3fa9c1d2-1024.webp" },
      { "w": 1448, "h": 2048, "avif": "/books/book-1/3fa9c1d2-2048.avif", "webp": "/books/book-1/3fa9c1d2-2048.webp" },
      { "w": 2896, "h": 4096, "avif": "/books/book-1/3fa9c1d2-4096.avif", "webp": "/books/book-1/3fa9c1d2-4096.webp" }],
    "blurDataURL": "data:image/webp;base64,..." },
  "pages": [], "previewCount": 2, "updatedAt": "2026-11-22T00:00:00Z" }] }
```

Privacy invariant: `pages.length ≤ previewCount` (single) or `≤ 2 × previewCount` (spread). The schema rejects anything beyond that, and `check-public` fails if `public/books` contains a file the manifest does not mention.

### Image pipeline

| Step | Decision |
|---|---|
| Input | JPEG, PNG, TIFF, WebP |
| Sizes | long side 1024 / 2048 / 4096, no upscaling |
| Formats | AVIF + WebP. WebGL textures use WebP, `<picture>` uses AVIF with a WebP fallback (AVIF is supported by ~96.7%, [caniuse](https://caniuse.com/avif)) |
| Colour | converted to sRGB before export |
| Names | `<hash>-<w>.<ext>`, hash of the original's content; in production `Cache-Control: public, max-age=31536000, immutable` |
| Blur | 16 px WebP, base64 in the manifest |
| Test stage | originals in `content/originals/<slug>/` (git-ignored) → `public/books/<slug>/` (in git) |
| Production (phase 6) | R2 `books-originals` (private) → R2 `books-public` (custom domain) |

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

### Viewer

**What is known about the original.** Apple documents one thing: for a single-sided page the front content partially shows through on the back, and with the spine in the middle pages must be double-sided ([Apple](https://developer.apple.com/documentation/uikit/uipageviewcontroller/isdoublesided.md)). There is no frame-by-frame analysis of the Curl geometry; every implementation is a reconstruction on a cone or a cylinder. Highlight, shadows and thresholds are design targets, tuned by eye.

Formulas and constants below are labelled individually. The remaining decisions in this section (gesture, shadows, texture selection, on-demand rendering) are design recommendations from the notes without a primary source unless a link is next to them.

**Shader or CPU (decided in the PoC).** A mesh is needed either way; the per-pixel bend of a single quad is rejected above. Option A, the default: the vertex shader bends the mesh on the GPU and the fragment shader paints the back face and the shadow. Option B, the fallback: `BufferGeometry` positions are recomputed in JavaScript every frame, with three.js built-in materials and lights. B is easier for someone who has not written GLSL, but the back face and the shadow under the page still need custom logic. The expectation that a few thousand vertices per frame will not slow a phone down is not verified — it is measured with the FPS counter in the PoC.

**Scene.** A transparent canvas (`alpha: true`, `antialias: true`) over the book area. MSAA smooths the page silhouette; image sharpness comes from mipmaps and anisotropic filtering. Camera: a `PerspectiveCamera` with a narrow angle; the flat page coincides with the page's CSS rectangle, and the pointer is projected onto the page plane with a ray. Meshes: (1) the turning page — `PlaneGeometry` with 64×64 segments (starting value), `ShaderMaterial`, `side: DoubleSide`; (2) the page underneath — a flat quad with an analytic shadow; (3) in spread mode — a static left page. DOM sits under the canvas: `StaticBook` and `EndCard`.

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

**Parameters** (`poc/src/config.ts`, later `packages/page-curl/src/core/config.ts`; all are starting values, tune by eye):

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
| Cone (`uTaper`) | 0 (off) | R varies linearly along the axis — a cheap substitute for Project Austin's cone/cylinder blend |
| DPR | `min(devicePixelRatio, 2)` | — |
| Camera FOV | 25° | not in the notes |

**Constraints.** `P` is clamped so the page does not tear off the spine: `|P − S| ≤ |G − S|` for both spine corners `S` (the note says "a circle of radius W", unsourced; the generalisation to an arbitrary `G` was made while assembling this plan — verify). Near the spine `R → Rmin`.

**Gesture.** Pointer Events; `setPointerCapture` on `pointerdown` ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture)); `touch-action: pan-y`, locking to horizontal when `|dx| > |dy|`; `pointercancel` → spring back. The position is written to a ref and uniforms are updated in rAF, with no React state. States: `idle → pressed → dragging → settling → idle`. A tap on the edge zone, arrow keys, PageUp/PageDown and back/forward buttons trigger a programmatic turn. Turning back starts from the left edge.

**On-demand rendering.** The rAF loop runs only while the pointer is down or the spring has not settled; an `IntersectionObserver` stops it when off-screen.

**Textures.** `need = page long side in CSS px × min(DPR, 2)`; take the smallest variant ≥ `need`, but no larger than `gl.getParameter(MAX_TEXTURE_SIZE)`; on phones the ceiling is 2048. All preview textures (4–8 per book) load when the book opens, via `ImageBitmapLoader`. Mipmaps on, `LinearMipmapLinearFilter`, `anisotropy = renderer.capabilities.getMaxAnisotropy()` (the extension is present on 99.5% of devices, [web3dsurvey](https://web3dsurvey.com/webgl2/extensions/EXT_texture_filter_anisotropic)).

**Robustness.** `webglcontextlost` / `webglcontextrestored` handlers ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event)); on loss show `StaticBook`. `prefers-reduced-motion: reduce` → instant change or crossfade. No WebGL2 → `StaticBook` with buttons. `aria-live` announces the page number. Height uses `100dvh`/`svh`.

**Single page and spread are one mechanism.** Sequence: `faces = [cover, ...pages]`.

| | `single` | `spread` |
|---|---|---|
| Spine | left edge | middle |
| Sheet k | front `faces[k]` | front is the right page, back is the next left page |
| Back face | same texture, whitened (`uHasBack = false`) | its own texture (`uHasBack = true`) |
| Cover | first sheet | alone on the right; its back is `pages[0]` |
| Last preview sheet | `EndCard` under it | back whitened (the next left page is not public), `EndCard` on the right |

**End of preview.** No quad is drawn under the last sheet; the canvas is transparent and the DOM block `EndCard` shows through (text + contact link; later "buy"). The shadow is drawn on top with alpha. Turning forward stops there; turning back still works. Textures beyond the preview do not exist.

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

### Checkpoint: grill-me

After the PoC, a question session on the "Open questions" section, taking `poc/NOTES.md` into account. Phases 2–8 below are provisional; this document is updated after the session.

### 2. `packages/page-curl` and the site scaffold (provisional)

- **Goal:** the PoC core becomes a package and the Next.js site consumes it.
- **Tasks:**
  - Package: move `curl/*`, textures and config into `src/core` (no React). A React wrapper `PageCurl` as a separate entry point: `'use client'`, three.js lifecycle in `useEffect` with full cleanup. Props: `pages`, `layout`, `quality`, `onPageChange`, an end-of-preview slot. Imperative handle: `next()`, `prev()`, `goTo()`. `StaticBook` as the fallback. `poc/` switches to importing from the package and stays as the component's playground.
  - Site: `pnpm create next-app` in `apps/site` (App Router, TypeScript, Tailwind, ESLint), bring versions in line with the table; `cacheComponents: true`; Vitest, Playwright (chromium); wire up the workspace package; a dev-only `/lab/viewer` page; context loss, reduced motion, `EndCard`; a test hook `window.__viewer.getState()` and `data-page`, `data-state` attributes.
- **Acceptance:**
  - `pnpm -r build` passes; `pnpm list next react typescript tailwindcss` shows the versions from the table; `apps/site` has no `middleware.ts` and no `tailwind.config.*`.
  - Playwright: drag from the right edge past the middle (`page.mouse` with `steps`) → `data-page` +1; a short drag → no change; `ArrowRight` → +1; after the last sheet `data-state="end"` and `EndCard` is visible; `emulateMedia({ reducedMotion: 'reduce' })` → the page changes without animation; `WEBGL_lose_context.loseContext()` → the page stays visible; at rest `getState().rendering === false`.
  - Build: three ends up only in the viewer's lazy chunk.
- **Out of scope:** real scans, the editor, site design.

### 3. Image pipeline and the in-place editor (test stage, provisional)

- **Goal:** in development mode, click Edit on the site, add a book block, drop scans into it, move and resize blocks on the grid — and see the result immediately in the real viewer.
- **Tasks:**
  - Pipeline: `sharp@0.35.5`, zod schema (`schema.ts`), `processImage.ts` (one module shared by the script and the editor), `storage.ts` (interface + fs implementation), `process-images.ts`, `check-public.ts`.
  - Editor: `EditModeProvider` and an Edit/Done toolbar; `book`, `text`, `image` blocks; grid on `react-grid-layout@2.2.3` (fallback: CSS grid + dnd-kit); block chrome: outline, drag handle, resize handle, delete, settings popover; "add block". Book settings: dropzone (`react-dropzone`), page order (dnd-kit sortable), `layout`, `previewCount`, texts, status. For files still processing, preview uses a `blob:` URL (browsers cannot show TIFF — a placeholder until the derivative is ready).
  - Saving: autosave to `content/site.json` and `content/books.json` through `/api/edit/*` Route Handlers (files via `request.formData()`), undo of the last change.
  - Isolation: editor code is loaded through `next/dynamic` only when `NODE_ENV=development`; outside dev `/api/edit/*` respond with `notFound()`.
- **Acceptance:**
  - Vitest: JPEG/PNG/TIFF fixtures yield up to 3 sizes × 2 formats, long side ≤ 4096, no upscaling, a `blurDataURL` present; the hash is stable; the manifest passes the schema; a page beyond the preview limit is rejected.
  - Playwright (dev): add a book block → file into the dropzone → the page is visible in the viewer; resize a block → `w`, `h` change in `content/site.json`; reordering pages changes the order in `content/books.json`; undo restores the previous state.
  - `pnpm build && pnpm start`: `curl -i localhost:3000/api/edit/upload` → 404; client chunks of public pages contain no editor code (check the build report).
  - `pnpm check:public` passes.
- **Out of scope:** auth, cloud storage, deployment.

### 4. Site pages (provisional)

- **Goal:** a white, minimal site: a home page built from layout blocks (`content/site.json`), a book page, contact.
- **Tasks:** `next-intl@4.15.3`: `routing.ts` (`defineRouting`), `navigation.ts` (`createNavigation`), `request.ts`, `proxy.ts`, `app/[locale]/`, `generateStaticParams`; exclude `/lab` and `/api/edit` from the matcher; covers through `next/image` with `placeholder="blur"`; `generateMetadata` with `await params`, `alternates.languages`; `sitemap.ts`, `robots.ts` (disallow `/lab`); `ensureStatic = 'navigation'` on the book page; font through `next/font` with `latin`, `latin-ext`, `cyrillic` subsets; only `published` books are shown.
- **Acceptance:** `pnpm build` passes with `ensureStatic`; Playwright: home → 3 covers → click → book page → page turn works; with JS disabled the book page shows the static cover (`StaticBook`); `curl localhost:3000/sitemap.xml` lists all books and locales; `robots.txt` disallows `/lab`.
- **Out of scope:** prices, purchase, legal pages.

### 5. Deployment to Railway (provisional)

- **Goal:** the site on its own domain.
- **Tasks:** Railway Hobby ($5/month minimum, includes $5 of usage), region EU West Amsterdam ([pricing](https://railway.com/pricing), [regions](https://docs.railway.com/reference/regions)); `output: 'standalone'`; env `PORT`, `HOSTNAME=0.0.0.0`; domain, preferably with DNS on Cloudflare (needed for R2 and Access in phase 6); CI: lint, typecheck, test, build.
- **Note:** the container disk is ephemeral and there is no dev editor in production. Content update: local editor → commit `content/books.json` + `public/books/` → redeploy.
- **Acceptance:** the production URL opens over HTTPS; `/api/edit/*` → 404; the page turn works on iPhone and Android; `curl -I` on a derivative returns 200.
- **Out of scope:** editor in production, payment.

### 6. (Optional) Editor in production

- **Goal:** uploading pages from the browser without a developer.
- **Tasks:**
  - R2: `books-originals` (private, no public domain, `r2.dev` off) and `books-public` (custom domain `img.<domain>`). 10 GB-months free, egress free ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)).
  - Upload: `POST /api/edit/upload-url` issues a presigned PUT (`expiresIn: 300`, Content-Type signed, key `originals/{bookId}/{uuid}.{ext}`) → the browser sends the file with XHR and progress → `POST /api/edit/process`: `HeadObject` (size), first bytes through `file-type`, sharp, derivatives written only for preview pages.
  - Manifest: `manifest/draft.json` and `manifest/published.json` in R2; publishing is `updateTag('books')` from a Server Action.
  - Auth: a shared password (scrypt hash in `ADMIN_PASSWORD_HASH`), `iron-session` (`SESSION_SECRET` ≥ 32 characters; cookie `httpOnly`, `secure`, `sameSite: 'strict'`); session check in every Route Handler and Server Action; `Origin` check; in-memory login rate limit (5 failures per 15 minutes). A second layer when DNS is on Cloudflare: Access (Free plan, up to 50 users, [Cloudflare](https://www.cloudflare.com/plans/sase-zero-trust.md)).
  - Remove the dev-only guard, replace the fs `storage` implementation with R2; `images.remotePatterns` for the image domain.
- **Acceptance:** without the cookie every `/api/edit/*` → 401; a request without `Origin` → 403; `curl` on an object in `books-originals` without a signature → denied; `books-public` holds no objects missing from the published manifest; after publishing the book page updates without a deploy.
- **Out of scope:** roles, CMS, database.

### 7. (Optional) Extension point: purchase

- **Now:** the site is informational, with no prices and no buttons. The schema has `buyUrl?: string` on a book; the link is shown in `EndCard` and on the book page only when the value is set and the flag `NEXT_PUBLIC_ENABLE_BUY=1` is on.
- **Simplest option:** a Stripe Payment Link — a plain link `https://buy.stripe.com/...?locale=pl`, no backend of our own ([Stripe](https://docs.stripe.com/payment-links/customize)). It supports a shipping address with a country restriction, a fixed shipping rate per order, adjustable quantity and a terms-consent checkbox. It does not support shipping that depends on the number of books ([Stripe](https://docs.stripe.com/payments/during-payment/charge-shipping.md?ui=full-page)) or stock counted in copies.
- **Precondition:** seller details and legal pages, per the project document "Чек-лист запуска - Польша" (launch checklist, Poland); not repeated here. The Przelewy24 payment method adds its own website requirements ([P24](https://docs.stripe.com/payments/p24)); it is not required.
- **Acceptance:** in Stripe test mode the link opens the page in Polish, a test payment goes through, and the order with its address is visible in the Dashboard.

### 8. (Optional) Publishing the component

- **Goal:** `packages/page-curl` as an open npm package and a portfolio piece. Basis: the research found no open, maintained React library with a true pointer-following bend (see "Rejected").
- **Tasks:** name and licence (see "Open questions"); ESM build + types; `three` and `react` as `peerDependencies`, with the core working without React; README with a GIF, the API and limitations; a demo based on `poc/`; a short write-up of the technique (cylinder, axis from the pointer, shadows) with an honest comparison to the libraries in "Rejected".
- **Acceptance:** `pnpm pack` → install into a clean Vite project → the page turn works.

## Open questions

| # | Question | Options | The plan assumes |
|---|---|---|---|
| 1 | Single page or spread | `single` everywhere; `spread` on wide screens; set per book | `single` on phones, chosen per book in the editor; the cover is the first sheet |
| 2 | What "the first 2 pages" means | 2 pages / 2 spreads; does the cover count | The cover does not count; `previewCount = 2` units (pages in `single`, spreads in `spread`) |
| 3 | Scans | per page / per spread | Per page; if spreads, `processImage` cuts them in half |
| 4 | Page aspect ratios of the three books | — | Taken from the file (`w`, `h`); needed for scene layout |
| 5 | Languages and default locale | ru, be, pl, en (the lists in the notes differ: one also has `uk`) | Test stage — `ru`; `pl` is added before selling is enabled |
| 6 | Informational site or shop | no prices and no "buy" / phase 7 | Informational: e-mail only |
| 7 | Domain | — | Not `.pl`, name not chosen; DNS on Cloudflare |
| 8 | Is an editor in production needed | local + redeploy / phase 6 | Local is enough |
| 9 | `EndCard` text and action | "End of preview" + e-mail / + "buy" | Text + contact link |
| 10 | Sound and haptics | yes / no | No |
| 11 | How close to Apple | "similar" / tuned against a screen recording | Tuned by eye next to a real iPhone: there is no frame-by-frame reference |
| 12 | Cone on corner grabs | off / `uTaper` | Off, can be turned on from the panel |
| 13 | Turning back, and buttons | gesture only / + buttons and keys | Gesture + buttons + keyboard |
| 14 | Shader or CPU | A (GLSL) / B (deformation in JavaScript) | A; decided after the PoC |
| 15 | Editor grid | number of columns; free placement / auto-compaction | 12 columns, vertical auto-compaction (starting value) |
| 16 | Mobile layout | derived from the desktop grid / defined separately | Blocks in one column ordered by `y`, then `x` |
| 17 | Block types | `book`, `text`, `image`; anything else | These three |
| 18 | Component package | name, licence, whether to open-source | Name not chosen; MIT; publishing is phase 8 |
| 19 | Fate of `poc/` | component playground / delete after phase 2 | Stays as the playground |

The defaults in rows 5–7 come from project context (the books' languages, the wish about the domain, the undecided "shop or showcase site" choice), not from the notes.

## Not verified

| What | Status | How to verify |
|---|---|---|
| Geometry of Apple's Curl | No primary analysis; the path to the setting in current iOS is unconfirmed | Screen recording of an iPhone, frame-by-frame comparison |
| Vector form of the cylinder, axis from the pointer, the `L < πR` branch | The researcher's derivation; re-derived by hand while assembling the plan | Unit tests in phase 1 |
| Spine constraint | Unsourced | Visually in `poc/` |
| Every value in the parameter table | Heuristics | Tuning panel |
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
| zod version | Not in the notes | `pnpm view zod version`, then pin |
| Maintenance status of the old dnd-kit | No releases since December 2024 | GitHub |
| R2: CORS format, conditional writes (`If-Match`), maximum single PUT; Cloudflare Access details | Unconfirmed | R2 documentation in phase 6 |
| XHR for upload progress | From memory | Phase 6 |
| Canvas screenshot practice in Playwright; GitHub Actions versions | Not checked | playwright.dev |
| Date of the web3dsurvey statistics | Not stated | The site |
| Stripe: fees; message for non-allowed countries; product image display; turning off Adaptive Pricing | Fees were read through a summarised page; the rest was not found | stripe.com/pl/pricing, sandbox |
| `react-grid-layout@2.2.3` with React 19.3 | Declared "React 18+", not checked with 19 | Install in phase 3, run the example |
| CPU deformation (option B) on phones | Expectation without measurement | FPS counter in the PoC |
| Consuming a workspace package in Next 16.4 (`transpilePackages` or building the package) | Not checked | Next documentation, `pnpm -r build` in phase 2 |
| Auto-compaction and mobile breakpoint rules in `react-grid-layout` 2.x | Not read | Package documentation in phase 3 |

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
- https://registry.npmjs.org/react-dropzone · https://registry.npmjs.org/@dnd-kit/core
- https://packages.ecosyste.ms/api/v1/registries/npmjs.org/packages/react-grid-layout · https://socket.dev/npm/package/react-grid-layout/overview/2.0.0
- https://registry.npmjs.org/file-type · https://registry.npmjs.org/iron-session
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
