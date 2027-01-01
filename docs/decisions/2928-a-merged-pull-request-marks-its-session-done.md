# 2928. A merged pull request marks its session done

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

The session that opened a pull request never said that it was merged, so its row and its chat looked as if work was left
([#2656](https://github.com/snuffish-labs/moonvane/issues/2656)). Snuffish picked direction 2A, *Row and strip, done by
itself*, from [three](https://claude.ai/artifact/GvZXajpEFyxh5uD1DvjjJ5) on 2027-01-01. Not picked: a line in the chat,
and a band that asks whether the session is done. [Decision 0063](0063-a-session-marks-itself-done.md) left a merged pull
request out because it comes late. It still does, so it stands beside Claude's word and doesn't replace it.

## Decision

- **The row says *Merged · !482* in place of Done,** and the strip over the chat says it with Archive. What the pick left
  open follows.
- **A merge counts as Claude's word that the work is finished.** The checks of 0063 still hold: no turn runs, nothing waits
  for you, and nothing is left to commit or push. Claude's next work takes the mark off in the same way.
- **The mark is made once.** Until then it waits, also over a restart. Claude's next work, or your own Mark done or Mark not
  done, ends the wait.
- **A question holds it back,** also one Claude asks without answers to pick from, since nothing was reported with it.
- **It goes once the session works on something else:** on another branch than the merged, the target's or the main one, or
  with new commits on the same branch.
- **A merge belongs to the session's branch.** Every session that works on that branch says it, as MoonVane doesn't know
  which of them opened the pull request. One from the main branch, such as a release, is no session's.
- **MoonVane keeps which pull request a branch had,** in `session-merges.json`. The lists have only open ones, and the
  worktree of a merged branch is often gone by the time they are read.
- **The time is when MoonVane saw the merge.** The hosts are asked only how a pull request ended, not when.

## Consequences

- A pull request that opens and is merged between two syncs is never seen, and neither is one in a repository on GitHub you
  don't track.
- Sessions that share a long-lived branch which isn't the main one, such as `develop`, are all marked done when that branch
  is merged.
- The strip goes back to Open PR once the branch has newer commits pushed, and to the new pull request once that is open.
- A row that says Merged no longer says how the work was checked. What was merged has been through its own checks.
