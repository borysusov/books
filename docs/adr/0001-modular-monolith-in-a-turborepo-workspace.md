# Modular monolith: feature packages in a pnpm + Turborepo workspace

The site must stay easy to extend (video and other features later) and must be able to become a feature of a bigger personal "hub" app. We build one Next.js app as a thin shell over feature packages (`features/books`, `features/editor`, `features/auth`, `packages/page-curl`, a shared `ui` package); each package exposes only a public entry point, and a lint rule forbids importing another package's internals. A future hub is a second app in the same workspace importing the same packages. Turborepo runs the task graph (build `page-curl` before the site, test only what changed) with caching.

## Considered Options

- **Micro-frontends (module federation)**: rejected. They solve independent deployment for many teams; for one developer and three Books they add runtime loading, version skew and deployment work with no benefit, and would read as misapplied in a portfolio.
- **One app per feature sharing only the design system**: rejected; the books feature could not be embedded in another app without copying it.
- **Plain pnpm workspaces without Turborepo** (the original plan): outgrown once there are five or more packages with build, lint and test tasks.
