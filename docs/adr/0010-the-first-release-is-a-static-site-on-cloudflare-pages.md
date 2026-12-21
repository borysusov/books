# The first Release is a static site on Cloudflare Pages; a server returns with Edit mode

The first Release goes online without Edit mode, as plain files with no server, on Cloudflare Pages' free plan, so it costs nothing to run. Visitors see the same site as today. The release build is made on the Owner's Mac by one `pnpm release` command: it reads the published Books from `BOOKS_STORE`, exports the public Screens with Next.js static export, copies the public Web copies into the output at their `/books/…` paths, and uploads the folder with `wrangler`. The real Books never reach the repo or CI, and new content means a new Release. Edit mode, sign-in, `api/auth` and the `lab` screens stay in the code and keep working in dev and e2e; only the release build leaves them out. With no `proxy.ts`, `/` is a white page whose first script picks the Site language by the same rule as `negotiate` (the language cookie, then an exact match with the browser's languages, else en) and redirects. When Edit mode ships, a server comes back (Railway, as ADR-0007 assumes), and with it R2 for content and images (ADR-0003).

## Considered Options

- **Railway now, with Edit mode**: rejected for the first Release; it costs money to run before Edit mode exists, and launch doesn't wait for Edit mode.
- **A server on Cloudflare Workers (OpenNext)**: rejected; Cloudflare's guide steers new Next.js apps away from OpenNext, and one project reports that Workers rejects Next 16's `proxy.ts`, which runs on the Node.js runtime.
- **Images from a public R2 bucket**: rejected for the first Release; it adds a bucket and a domain to set up, and the Web copies of three Books fit easily in the build.
- **Building on Cloudflare's servers**: rejected; the build would need the real Books from R2 or the repo, and they stay off the repo.

## Consequences

- Static export with `cacheComponents: true` is not confirmed in Next.js's docs; #365 checks it with a test build first. It fails (Next 16.4.6 stops with "PPR cannot be enabled in export mode"), so the release build runs without Cache Components, keeping `'use cache'` through `experimental.useCache`; dev, e2e and Edit mode stay on them.
- `frames:check` compares the static build against `main`'s server build once, in #365's PR (ADR-0009).
