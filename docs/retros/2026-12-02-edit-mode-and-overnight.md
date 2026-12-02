# Retro: Edit mode grill, spec, tickets and the first overnight run (spec #77; #84, #72, #67, #66, #78, #79)

## What went wrong (largest first)

1. **Auto-fix was refused in auto mode.** Three of five ticket sessions hit the auto-mode check on `mcp__ccd_pr__set_monitor`; #67 ran with no Auto-fix at all, so nothing watched its PR overnight. The owner's user settings now allow `mcp__ccd_pr__bind_pr` and `mcp__ccd_pr__set_monitor` (outside the repo, which is public).
2. **Stale plan text.** The Architecture section of `docs/plan.md` still described upload routes, grid blocks and `content/*.json` on disk, long after the decisions changed. Agents are pointed at `docs/plan.md`, so it would have steered the Edit mode tickets wrong. The section now points at the manifest schema and the code instead.
3. **Missing site text fails silently.** After #78, a store not re-seeded shows no site title, no intro and an empty tab title, with no error. It surfaced only in a session report. A ticket makes the schema require the site title.
4. **A zsh array off-by-one** created six issues with titles one ticket out of step with their bodies (the second such slip). `~/.claude/CLAUDE.md` now says: no shell arrays, and for bulk writes to an outside service create one, check it, then do the rest.

## What went right

- The grill asked "is it needed at all?" first: launch without Edit mode, then text only, no grid, no uploads. The spec shrank from a layout editor to one `EditableText` component.
- Reading the seed during the grill caught that a re-seed would overwrite Owner text (ADR-0008) before any code was written.
- Four parallel ticket sessions each landed one clean PR with green CI. Sessions asked in their PRs (tab title, seed stop) instead of widening scope.

## Changes

- `~/.claude/settings.json`: Auto-fix tools allowed. `~/.claude/CLAUDE.md`: shell rule.
- `docs/plan.md`: stale Architecture tree and data types removed.
- Ticket: require the site title in the manifest.

## For next time

- Session briefs say "Follow AGENTS.md 'Pull requests'" and carry only what is specific: the files, what already exists on disk, the decisions, what done looks like.
- When starting sessions, check `list_sessions` that no two live sessions share a worktree folder (the app reuses folders of archived sessions).
