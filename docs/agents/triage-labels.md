# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |
| —                          | `backlog`            | Good idea, not now; parked by the owner  |

`backlog` is this repo's sixth state: the owner wants the idea kept but not worked on yet. `/triage` doesn't list it as needing attention. When the owner picks it up, move it back to `needs-triage`. It is not `wontfix`, which means rejected.

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Before you apply `ready-for-agent`, find the open tickets and PRs that change the same screen or file. Link the later ticket as blocked by the earlier one (**Blocking** in `issue-tracker.md`), so the two run one after another.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.
