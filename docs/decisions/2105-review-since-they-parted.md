# 2105. A Would conflict line opens Review on what changed since the two parted

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

The line on a session's row names the first file its work would conflict in, and opened Review on Branch vs main
([decision 0068](0068-forecast-merges-between-sessions.md)). That scope starts where the branch left `main`, and the
forecast where the two sides parted. For a session that committed on `main` itself, or one whose folder is below the
repository's top, Branch vs main can lack the file the line names, and Review didn't say so. Snuffish picked a scope of
its own for this from three drawn directions
([*What should picking the line open*](https://claude.ai/artifact/Qa2VpXoC4NbRgEBTNnW7gS), direction A) on 2026-12-27.
What was left to decide is which two "they" are when a row has several lines, and what happens when a line goes.

## Decision

- **The forecast says where they parted.** Each line carries the merge base its merge started from
  (`WouldConflict.parted`), and the page asks for the diff from that commit. Review works out no base of its own, so it
  can't differ from the forecast, whichever branch the work is said to land on. The diff ends at the folder as it is,
  committed or not, for the whole repository.
- **One line at a time.** A row can have a line for another session and one for `main`, each with its own commit. The
  scope is about the line you picked. Its button goes back to that line, or to the row's first when you picked none. One
  commit for all of them, the oldest, would be simpler, but a file can differ from the newer commit and not from the
  oldest, and then the named file would be missing again. Picking the other line while you write a comment goes back to
  the comment rather than drop it.
- **When the line goes, so does the scope.** The work merged, the other session was archived, or the line is about
  another branch now: Review then goes to Branch vs main, or to Whole session where that is empty, as after a finished
  plan. It does so also when the row still has another line, since that one is about other work. While a comment or a
  question is open under a line of code, Review waits with it, as it does before it reads newer changes, and the button
  stays until then.
- **It stands still while you read.** When the two part from a later commit, as after one takes the other's work in,
  Review starts from it at its next read, not under your eyes. That is how every scope treats newer changes.

This replaces what 0068 says of the scope the line opens. The rest of 0068 stands.

## Consequences

- When git fails, the forecast takes every line of the repository's rows away (0068), and this scope with them. The line
  is back after the next forecast that works, and picking it opens Review there again.
- The forecast is as old as the last turn that ended. A file the session changed back since then isn't in the diff, and
  Review shows the rest, as for any file that was asked for and is gone.
- Git names a conflict in a file the other side renamed by its new name. This session's side has it under the old one, so
  Review doesn't find it by the name on the line and shows all the changes, with that file among them.
- The scope says "they" and not who. With two lines on a row only the line you picked tells which.
- Review has seven scopes while the line is there. They go on two rows in a small window.
