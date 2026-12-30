# 0043. The pages every PR edits are shaped so parallel PRs merge cleanly

- **Status:** Accepted; its way of numbering records superseded by [1529](1529-records-take-the-pull-requests-number.md),
  and its union merge of the decisions index by [2489](2489-a-record-is-listed-nowhere-else.md)
- **Date:** 2026-12-21

## Context

Several lanes open PRs at once, and each one falls behind `main` as the others merge. Replaying the merges of `main`
into PR branches from 2026-12-10 to 2026-12-21 showed where they conflicted: `docs/design/README.md` 74 times,
`docs/architecture.md` 28 and `docs/design/plan.md` 23, more than any source file. Each of those conflicts came from
the page's shape, not from two PRs wanting different things:

- The design base's views and architecture's pieces were tables with one long line per row. Two PRs that changed
  neighbouring rows, or different sentences of one row, touched the same lines.
- The plan's steps sat on touching lines, so ticking RX4 and RX5 in two PRs conflicted.
- Two PRs each took the next decision number. This record was written as 0039, and another PR merged its own 0039
  first; redone as 0042, it lost that number the same way. Their rows in the decisions index conflicted, while a
  clash of numbers itself would merge unseen.

## Decision

- **A blank line between items.** In `docs/design/plan.md`, `docs/design/README.md` and `docs/architecture.md`, every
  list item has a blank line before it. Git merges edits that an unchanged line parts, so ticks and edits on
  neighbouring items no longer conflict.
- **Lists, not tables, for views and pieces.** The design base's views and architecture's pieces are lists:
  the name in bold, the board or the files, then what it does. The words in them are unchanged.
- **The decisions index merges by union.** `.gitattributes` gives `docs/decisions/README.md` `merge=union`, so two
  new rows both stay. A union merge keeps both sides of any conflict, so it is used only on that index, where rows are
  added rather than edited.
- **Clashes fail the docs check.** `npm run lint:docs` fails when two records share a number, when the index lists a
  record twice, and when an item in those three pages has no blank line before it. A PR whose number was taken first
  takes the next free one when it merges `main` in.

## Consequences

- A PR takes a decision number as before; the check, not a reservation, catches a clash. With GitHub's merge queue
  on `main`, the queue runs the check on the merged result, so a clash can't reach `main`.
- `merge=union` works in a local `git merge`, where agents resolve conflicts. Whether GitHub's own merges honour it
  is not relied on.
- Rows that two PRs change in the same sentence still conflict, as they should.
- Pages that conflict less (`DESIGN.md`, the guide's pictures, `src/main.ts`) keep their shape. Lanes that own
  separate folders avoid those.
