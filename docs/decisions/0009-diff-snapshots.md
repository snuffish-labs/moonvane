# 0009. The review diff compares git trees, snapshotted with a spare index

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

Plan step 6 reviews what Claude changed, with the scopes in the design base: This turn, Since my review (the
default), Whole session and Branch vs main. Only the last one is a commit git already has. The others are points in
time inside the user's uncommitted work, and Claude's new files are untracked, which `git diff HEAD` leaves out.

Other ways to keep those points: `git stash create` (leaves out untracked files), copying the folder (slow, and
needs its own ignore rules), or a diff library over files we read ourselves (a dependency, and ignore rules again).

## Decision

- `snapshot(cwd)` in `src/diff.ts`, run by the main process, stores the folder as a git tree: it copies the index to a temporary file,
  runs `git add --all` with `GIT_INDEX_FILE` pointing at the copy, then `git write-tree`. The user's own index, and
  so what they have staged, is never touched. `.gitignore` decides what counts, the same as for `git status`.
- `diffSince(cwd, base)` snapshots the folder now and runs `git diff` from `base` (a commit or an earlier snapshot)
  to it, with rename detection, and parses the patch into files, hunks and numbered lines. Every scope is then one
  call with a different `base`.
- git's output over 64 MB, or any git failure, is an error with git's own message, not a partial diff.

## Consequences

- Each snapshot writes the changed files as loose objects into the repository's object store. They are unreferenced,
  so `git gc` prunes them after two weeks; a session that keeps editing large files grows `.git` until then.
- A large untracked folder that is not ignored is hashed on every snapshot. If that is slow in practice, the review
  view can show it as one folder entry instead.
- It lives in Klådler's main, not `packages/core`: the packaged main is only `dist`, with no `node_modules`, so it can't import the core at run time.
- Klådler needs `git` on the user's `PATH`, which Claude Code already does.
