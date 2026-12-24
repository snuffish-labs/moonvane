# 0084. The order to land a coordinator's sessions in comes from git, and a push doesn't hold their done mark

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A coordinator's sessions each work on a branch of their own, and nothing in MoonVane pushes one. Someone has to push them
in an order in which each still merges. The coordinator knows what it told whom, but not what git will say, and each time
it works out an order costs a turn. The merge forecast ([0068](0068-forecast-merges-between-sessions.md)) compares two
folders at a time, leaves generated files out and says nothing of an order.

[0063](0063-a-session-marks-itself-done.md) marks a session done only once everything is pushed. A coordinator never asks
for a push, so its sessions would never all be done, and the moment to look at the order would never come.

## Decision

- **Git works the order out, without a turn.** A branch goes after the one it is built on. Of the rest, each time the
  session that started first and merges cleanly goes next. Those that merge nowhere come after them, and then those with
  nothing to push or without their worktree.
- **It is computed in the object store.** `git merge-tree` and `git commit-tree` stack the branches on the branch the work
  lands on. No ref, index or file of anyone's changes. What isn't committed counts, as in the forecast.
- **Every file counts here,** also a lockfile or another generated one that the forecast leaves out: a push that conflicts in a
  lockfile still doesn't merge.
- **One folder git can't read doesn't take the order from the others.** Its row has what git said.
- **What the coordinator's own folder holds is no session's work,** also when it was never pushed: sessions that began on the
  same local commit aren't built on each other.
- **A conflict is marked, not solved.** Both sessions of a pair say which one they would conflict with. One that conflicts
  with neither another alone nor the branch, but with several together, says that it does so in its place.
- **Your order wins over all of that.** It is kept by the coordinator's link in `landing.json`. A session that starts later
  goes last. The reasons are worked out again for your order, so one that stands before the branch it is built on says so.
  An order moved back to MoonVane's own is MoonVane's again.
- **One git at a time, 60 seconds at most,** after a turn and with each read of what isn't pushed, and only when a branch, a
  folder or the branch they land on moved. After that the page says that git took too long, with the sessions in the order
  they had.
- **Unpushed commits don't hold back the done mark of a session a coordinator started.** Files that aren't committed, and a
  folder that can't be read, still do. For every other session 0063 holds as it was.
- **Done isn't closed until the push.** The coordinator can still write to such a session under your word, such as to rebase it
  on another, and your words last until its commits are pushed or you mark it done yourself. It no longer counts among the
  three that may be open.
- **A session's work goes on where its handoff went.** When you run the next phase in its worktree, that session is the one
  that has to be done.
- **"All are done" is a fact MoonVane checks.** Every session is marked done, everything is committed, and nothing runs or
  waits. The coordinator is told once, and again only after one of its sessions had work since.

## Consequences

- "Done" on such a session no longer means pushed. Its row counts the commits that aren't, the coordinator's row says
  `4 done · nothing pushed`, or how many of the sessions still have
  some, and the fact for the coordinator says how many branches wait. No total of commits is given anywhere: a branch built
  on another holds that one's too.
- The order is as good as the last fetch: a branch that moved on the remote since is seen after the next one.
- A clean merge is no promise that the result builds. The page says "merges cleanly" and nothing more.
- With many sessions that all conflict, git compares each such session with every other. The 60 seconds bound that.
- A fact not told before a quit is gone, as with every wake, so a coordinator whose sessions were all done by then isn't told
  after a launch. Its own turn and its row still say so, since the window works that out itself.
- The page pushes nothing yet. Pushing in this order, and the pull requests, are the next parts of CO14.
