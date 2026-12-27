# 2059. The line names the pull request the conflict came with

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

"Would conflict with main since PR 214 · README.md" named the pull request of the newest commit to the first file
([decision 0068](0068-forecast-merges-between-sessions.md)). An older commit may be the one the work collides with, and
0068 left that, since finding it would mean a merge per commit.

It was measured on this repository's history: a line changed in a file as it was 10 or 30 commits back, then compared
with `main`. In 160 such conflicts the newest commit was the wrong one 50 times. About half of the files had one commit
since, which needs no search. The largest number was 16.

## Decision

- **MoonVane finds the commit from which the work conflicts,** and names its pull request (`conflictsSince` in
  `packages/core/src/diff.ts`). It takes the commits on the target's own line that changed the first file since the two
  parted, and halves them: a merge with the middle one says in which half the conflict began. One commit needs no merge,
  16 need four, and 100 need seven.
- **What a merge settled doesn't count.** When the target took this branch in before and the session goes on with it, the
  target's commits from before that merge lack the branch's work and can conflict over what the merge settled. They
  count only if the work conflicts with that merge too.
- **When that commit names no pull request, the line has no "since".** Naming the next one that does would blame the
  wrong work.
- **The words on the row stay as they are.**

This replaces what 0068 says of which pull request is named. The rest of 0068 stands.

## Consequences

- A checkout that conflicts with its target costs a few more runs of git at each turn's end. On this repository, on a
  busy machine, naming the pull request took 25 to 145 ms at the median, where the newest commit alone took about 25. In
  a made-up repository of 40,000 files with 30 commits to one file it took about 240 ms. A checkout that doesn't conflict
  costs nothing more.
- When a conflict came, went and came again on the target, the search finds a commit where it began, which may not be the
  last one. None of the measured conflicts did that.
- The merges leave a few more unreferenced trees in the object store, the same ones each time while nothing changes.
