# The first Release is a static site on Workers static assets; a server returns with Edit mode

The first Release goes online without Edit mode, as plain files with no server code, an assets-only Cloudflare Worker on the free plan (asset requests are free), so it costs nothing to run. Visitors see the same site as today. The release build is made on the Owner's Mac by one `pnpm release` command: it reads the published Books from `BOOKS_STORE`, exports the public Screens with Next.js static export, copies the public Web copies into the output at their `/books/…` paths, and deploys the folder with Cloudflare's `cf` CLI (`cf deploy out`, pinned as a dev dependency), which reads the Worker's name, domain and serving rules from `apps/site/cloudflare.config.ts`: `/en` is `en.html`, and a missing file gets the nearest `404.html`, so each Site language has its own not-found screen. The real Books never reach the repo or CI, and new content means a new Release. Edit mode, sign-in, `api/auth` and the `lab` screens stay in the code and keep working in dev and e2e; only the release build leaves them out. With no `proxy.ts`, `/` is a white page whose first script picks the Site language by the same rule as `negotiate` (the language cookie, then an exact match with the browser's languages, else en) and redirects. When Edit mode ships, a server comes back (Railway, as ADR-0007 assumes), and with it R2 for content and images (ADR-0003).

## Considered Options

- **Cloudflare's Pages product, uploaded with its older CLI**: chosen first (#365), replaced on 2026-12-21 (#381) before anything was deployed. Cloudflare's docs now tell new projects to use `cf`, and Workers static assets serves `_headers`, `_redirects` and a nearest-`404.html` the same way, with a migration guide from Pages.
- **Railway now, with Edit mode**: rejected for the first Release; it costs money to run before Edit mode exists, and launch doesn't wait for Edit mode.
- **A server on Cloudflare Workers (OpenNext)**, rather than plain files: rejected; Cloudflare's guide steers new Next.js apps away from OpenNext, and one project reports that Workers rejects Next 16's `proxy.ts`, which runs on the Node.js runtime.
- **Images from a public R2 bucket**: rejected for the first Release; it adds a bucket and a domain to set up, and the Web copies of three Books fit easily in the build.
- **Building on Cloudflare's servers**: rejected; the build would need the real Books from R2 or the repo, and they stay off the repo.

## Consequences

- Static export with `cacheComponents: true` is not confirmed in Next.js's docs; #365 checks it with a test build first. It fails (Next 16.4.6 stops with "PPR cannot be enabled in export mode"), so the release build runs without Cache Components, keeping `'use cache'` through `experimental.useCache`; dev, e2e and Edit mode stay on them.
- `frames:check` compared the static build against `main`'s server build once, in #365's PR; it measures server builds only now (ADR-0009).
- Workers' local runtime (Miniflare, which `cf` installs) is not the e2e server: `scripts/static-serve.mjs` mimics the two serving rules and the default caching, and its tests hold the answers Cloudflare's own asset Worker gave for the same paths (#381).
