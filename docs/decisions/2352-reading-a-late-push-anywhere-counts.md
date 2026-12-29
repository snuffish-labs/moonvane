# 2352. A push after the approval counts as seen wherever you read it

- **Status:** Accepted
- **Date:** 2026-12-29
- **Amends:** [2242. A push after the approval is yours to see first](2242-a-push-after-the-approval-is-yours-to-see.md)

## Context

Only *See the push* counted as seeing it. Someone who read the same changes in *Start review*, or compared the pushes in
*Iterations*, still had the pull request under *Needs you* ([#2261](https://github.com/snuffish-labs/moonvane/issues/2261)).

## Decision

**It counts once Files has had you read it,** on your own page and in *Start review*:

- **A comparison** that begins at the approved push or before it, and holds all that was pushed, counts when it shows, as
  *See the push* does.
- **Among every change** nothing says which are new, so each file the push changed must be marked viewed. Generated files
  aren't asked for. When the push put a file back as the target has it, that file isn't there to mark, so only a
  comparison counts.

Opening the page still doesn't count, as 2242 says.

## Consequences

- Your own page reads the list of pushes when Files opens while such a push waits. When that fails, Files says that
  reading there doesn't count.
