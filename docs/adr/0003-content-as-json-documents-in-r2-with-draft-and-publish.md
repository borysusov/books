# Content as JSON documents in R2, with draft and publish

Edit mode runs on the live server, so layout and Book data can no longer be JSON files committed to git (the server cannot commit, and Railway's disk is wiped on deploy). They live as two JSON documents in Cloudflare R2: `draft.json`, which Edit mode autosaves and undoes against, and `published.json`, which visitors see and which only a Publish action replaces. Writes are conditional (ETag) so two tabs cannot overwrite each other. We deliberately have no database; sign-in does not need one either (ADR-0007).
