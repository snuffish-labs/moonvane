# 1817. Landing commits what a session left, and a folder that is gone is made again on your press

- **Status:** Accepted; at a launch, a folder that held nothing uncommitted comes back by itself since [2679](2679-a-launch-makes-a-clean-folder-again.md)
- **Date:** 2026-12-26

## Context

In real use, a coordinator's sessions finished their work and left it uncommitted, since nothing told them to commit
([#1774](https://github.com/snuffish-labs/moonvane/issues/1774)). Such a session isn't done, and one of them held back
the push of all the others ([0088](0088-moonvane-pushes-on-your-press.md)).

A session whose worktree was deleted outside MoonVane said that Claude Code isn't installed, and nothing brought it back
([#1776](https://github.com/snuffish-labs/moonvane/issues/1776)). MoonVane put back only the worktrees it had removed
itself ([0091](0091-an-archived-sessions-worktree-goes.md)). Three ways were drawn for each, and Snuffish picked.

## Decision

- **A coordinator's sessions are told to commit on their own branch** before they report, and the proposal card says so.
- **Commit on Landing commits the rest, on your press alone.** It takes every file that isn't committed, also one you put
  there yourself, on the branch MoonVane made for the session. It is refused when the number of files or the branch isn't
  what you saw, and while something works in that folder. No hook of the repository runs, since a session can write one.
- **The push leaves out what isn't ready.** It sends the sessions whose work is committed. One with files left waits, and so
  does one built on it, until that work is on `origin`.
- **A session whose folder is gone stops and says so.** Its worktree is made again from its branch when you press **Make the
  folder again** or write to it, and never by itself. Claude then hears that what wasn't committed is most likely lost.
- **It isn't made again when that could lose something:** when its commits are on no branch, or when only a folder in the
  worktree is gone.

## Consequences

- A scratch file is committed with the rest unless you delete it first. The row says how many files there are.
- A check in a `pre-commit` hook doesn't run on what you commit here. It has to run in CI.
- The other sessions' branches can be pushed while one session's work is still open.
- A branch whose name isn't in git's list any more is found by the folder's name.
