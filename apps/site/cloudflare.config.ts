// The Release's Worker (ADR-0010, #381): `pnpm release` deploys apps/site/out as an assets-only Worker with
// `cf deploy out`, which reads this file for the Worker's name, domain and how it serves the files. There is no
// `assets.directory` field: the folder is the command's argument. `scripts/static-serve.mjs` serves `out` by the same
// two rules for e2e and `frames:check`; change both together.
import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'books-site',
    compatibilityDate: '2026-12-21',
    // docs/plan.md, "Deploy": the bare domain; `www` reaches it by a Cloudflare redirect rule (#377)
    domains: ['gotopole.by'],
    assets: {
      // `/en` is `en.html`; `/en.html` and `/en/` redirect to `/en`
      htmlHandling: 'auto-trailing-slash',
      // a missing file gets the nearest `404.html` up its path, so `/pl/missing` is the Polish not-found screen
      notFoundHandling: '404-page',
    },
  },
});
