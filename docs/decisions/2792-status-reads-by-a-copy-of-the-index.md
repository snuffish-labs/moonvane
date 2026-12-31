# 2792. A folder's status is read by a copy of its index

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

While MoonVane is in front it asks `git status` of each session's folder every 10 seconds. Git reads a file again when it was
written in the same second as the index, since the times can't tell whether it changed after. A checkout often leaves
thousands of files like that, as in a new worktree. The first git that may lock the index notes what it found there,
and the next ones are quick. MoonVane's own status takes no lock, so that it is never in the way of a git command Claude
runs. So it noted nothing, and read all those files again each time: 620 ms of CPU for 3,666 files, where 16 ms will do.

## Decision

- `gitStatus` goes by a copy of the index that MoonVane has git refresh once (`withKeptIndex`). The copy is made again when
  the index has changed.
- The copies are temporary files of the process that reads, and go when it ends. The repository's own index is only read.

Not chosen:

- **Let the status lock the index.** Git then notes it by itself. But a commit of Claude's at that moment fails on the lock.
- **Let the status lock only the copy.** It would still lock the index of each submodule, which has no copy.
- **Refresh the index when MoonVane makes a worktree.** That has to wait for the next second, so a session would start
  later, and it leaves out the worktrees and clones you make yourself.

## Consequences

- The first look after the index changed starts one more git, and costs what every look did before.
- A folder's copy is as big as its index, a few hundred kB for some thousand files. One stays for each folder until
  MoonVane quits, and after a crash until the system cleans its temporary files.
