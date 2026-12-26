# 0091. An archived session's worktree goes when nothing in it would be lost, and comes back with the session

- **Status:** Accepted. A worktree removed outside MoonVane can be made again too ([1817](1817-landing-commits-and-a-gone-folder-comes-back.md)).
- **Date:** 2026-12-24

## Context

Each session a coordinator starts gets a worktree in the profile ([0072](0072-worktrees-for-a-coordinators-sessions.md)),
and nothing removed one. Three sessions of a big repository leave three checkouts, each with its own `node_modules`, in
a folder you never look in. A worktree can also hold the only copy of something, and History can reopen an archived
session, which goes on in the folder it had.

## Decision

- **Archive removes the worktree** with `git worktree remove`, never with `--force`. Only a folder that is where MoonVane
  puts a repository's worktrees, and that this repository lists as its own (`worktreeRepository`), is ever removed. Your
  own worktrees and a teammate's pull requests are not touched.
- **The branch is never deleted.** It keeps the commits.
- **It stays, and the status bar says why, when**:
  - files aren't committed, or commits aren't pushed. In a repository without a remote there is nowhere to push to, so
    commits don't keep it.
  - no branch is checked out, since nothing would keep its commits.
  - git ignores something in it that no tool makes again: a folder, such as the `docs/handoffs` MoonVane writes, or a file
    that the repository's own folder doesn't have just so, such as a `.env` that somebody filled in.
  - git was told not to look at a file's changes (`update-index --skip-worktree` or `--assume-unchanged`).
  - another session in the list is in it, stopped or not. Archiving the last one removes it.
  - a program still runs in it 3 seconds after its session ended, such as a dev server or a terminal of yours.
- **What git ignores and tools make again goes with it**: installed packages, builds, caches, test reports and logs, by a
  list of names in `keeps.ts`. A name that isn't on it keeps the worktree. That leaves a folder too many now and then,
  where the other way round would delete somebody's data.
- **Reopen, Continue in a new session and Back to CLI in History bring it back**, at the same place on the same branch,
  as that branch is by then. The alternative was to only say that the folder is gone, but Claude Code finds a
  conversation by its folder, so the conversation could then only be read. A file beside the worktrees says which
  repository and branch it was. When the branch is gone or checked out somewhere else, History says so. A new
  session from a decision or a screen brings it back too. So does a question to a phase, after which it goes again. A
  template is saved in the repository's own folder then.
- **Its folder is never given to another session**, also once the branch is gone. An old conversation would go on in
  somebody else's files.
- **A removal or a checkout that stopped halfway is put right** on the way back: what is left in the folder is moved
  beside it, as `.<branch>.left-<time>`, and none of it is deleted.
- **A commit counts as pushed once origin's main line, as last fetched, holds what the branch changed.** A branch that was
  squashed into main and then deleted on the remote is on no remote, and its worktree would stay for good. Git merges the
  two in its object store and compares the result with main (`hasLanded`). This counts for every session's row, not only
  here.
- **Back to CLI on an open session leaves the worktree**, since the command it copies goes there.

## Consequences

- Something of yours in a folder with a name on the list, such as `build`, goes without a word.
- One that came back for Back to CLI stays until you reopen the session and archive it again.
- A session that wrote a handoff keeps its worktree, since git ignores handoffs.
- A coordinator can't use a branch name again after you deleted that branch, unless you also delete the
  `.<branch>.json` file beside the worktrees.
- A worktree that came back has no `node_modules`, so the first test run installs again.
- When main changed the same lines after the merge, the merge no longer gives main's own files, and the commits count as
  not pushed again. The same without a fetch since the merge, and with a git before 2.38. The worktree then stays.
- A program that has a file open there but runs in another folder isn't seen.
- Stop on a phase that a plan started on its own archives that session without removing a worktree.
