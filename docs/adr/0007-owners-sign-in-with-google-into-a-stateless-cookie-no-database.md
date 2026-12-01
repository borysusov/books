# Owners sign in with Google into a stateless cookie; no database

Two or three Owners ever sign in, so sign-in is built to need no store of its own. The Allow-list is a list of verified Google emails in an environment variable on Railway (never in the repo, which is public). Sign-in is our own small flow in `features/auth`: `openid-client` does the OpenID Connect work with Google (discovery, PKCE, `state`, ID token validation), our code checks `email_verified` and the Allow-list, and `iron-session` seals the Owner's email into an encrypted httpOnly cookie that lasts 30 days from sign-in. Every Edit mode request re-checks that email against the current Allow-list, so removing an Owner and redeploying locks them out at once; rotating the session secret signs everyone out. Nothing needs a database, so ADR-0003's two JSON documents in R2 remain the only store.

Public Screens never read the session, so they stay static; Edit mode is its own route tree, guarded by `proxy.ts` and checked again in every Route Handler and Server Action.

## Considered Options

- **Better Auth (stateless mode)**: rejected; it works without a database, but brings plugins, adapters and its own cookie layout we would not use, and the Allow-list check would live inside its hooks.
- **Auth.js (next-auth)**: rejected; v5 is still beta and v4 is the old line.
- **Arctic**: rejected; deprecated by its author in July 2026.
- **Sessions in a database**: rejected; per-session revocation is not needed for two or three Owners, and the per-request Allow-list check covers removing one.
- **Allow-list in R2, editable from Edit mode**: rejected; adding an Owner is rare, and an editable list is extra UI and an extra way in.
