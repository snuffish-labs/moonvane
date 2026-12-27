# 0068. Sessions are told apart, not told: a merge forecast on their rows

- **Status:** Accepted; which pull request is named superseded by [2059](2059-the-pull-request-a-conflict-came-with.md), work that never lands on the default branch by [2101](2101-you-say-where-a-branch-lands.md), and the scope the line opens by [2105](2105-review-since-they-parted.md)
- **Date:** 2026-12-23

## Context

Several sessions often work in one repository at once, each in a worktree. That two of them changed the same lines
showed only when the second pull request reached the merge queue, after both sessions had moved on. MoonVane runs
every session and can see each folder, so it can say so while both still work (plan AW4, board *1A*). The questions
are what it compares, and who hears about it.

## Decision

- **The folders as they are, not the commits.** At each turn's end MoonVane keeps every checkout of the repository
  that has a session as a tree, as Review does, and asks git whether each pair would merge
  (`git merge-tree --write-tree`). Work that isn't committed counts, since a session commits late and the forecast
  is worth most early. It asks again when a session joins or leaves the repository, and at launch.
- **From where the two parted.** Each tree stands on its checkout's `HEAD`, and the merge starts at the merge base
  of the two. Two branches with no history in common aren't compared, since nobody merges them.
- **Against the branch the work lands on, as last fetched.** Each checkout is also asked against the branch
  `origin/HEAD` names, else origin's `main` or `master`, else a local one, when that branch holds a commit the
  checkout doesn't:
  "Would conflict with main since PR 214 · README.md". MoonVane doesn't fetch for it. A fetch moves refs in your
  repository and asks for the network and your credentials at every turn's end, and a line that says what your
  repository knows can't be wrong about what it knows. The pull request is the one the newest commit to the first
  file there names, as GitHub's squash (the number in brackets at the subject's end) and Azure DevOps ("Merged PR 214: …") write it; no number, no
  "since". An older commit may be the one the work collides with, and finding it would mean a merge per commit.
  A session on a branch that never lands there, such as a release branch, gets the line too: MoonVane doesn't
  know where a branch is going before it has a pull request.
- **Only between checkouts.** Sessions that share a folder see each other's edits on disk and aren't compared, and
  a session that only reads has nothing to merge. Repositories are kept apart: a clone MoonVane makes for a pull
  request shares no history with your checkout.
- **A line on both rows.** "Would conflict with Needs you groups · needs-you.ts": the other session's name and the
  first file, with "and 2 more" for the rest. A file Review folds away as generated doesn't count.
- **The line opens Review at the file.** Picking it shows that session's Review on Branch vs main, at the first
  file: what its branch did to the file, committed or not. Whole session would miss a change the branch made before
  this session started. It isn't always where the forecast started, which is where the two sessions parted: for a
  session that committed on `main` itself, or one whose folder is below the repository's top, the branch's changes
  can lack the file, and Review then shows the rest. A scope of its own for "since the two parted" would cover those
  and isn't on the board. The line is a button under the row, since the row is a button itself; in a workspace's
  slide-out it stays words, and on the rail the row holds the words.
- **You are told, the sessions aren't.** Nothing is sent into a session, and nothing rings or lands in Needs you.
  Which of the two gives way is yours to decide, and a session told mid-turn would stop to work on it.
  Since [0086](0086-a-coordinator-asks-and-your-answer-is-a-word.md) a coordinator is told of its own sessions, and asks
  you. MoonVane still tells no session.
- **Nothing in the repository moves.** No ref, index or working file changes. The trees and the two commits git
  needs for the forecast land in the object store, unreferenced, as Review's trees do. The commits carry a fixed
  date, so folders that didn't change give the same objects again and nothing new is written.
- **A row with a plan's phases is one row.** The line names the other row as the sidebar does, once, though every
  phase of a plan shares its folder.

## Consequences

- A forecast is as old as the last turn that ended in the repository. An edit you make yourself shows at the next
  turn's end.
- A conflict is git's word for it: two edits to the same lines, or to a file one side deleted. Two changes that
  merge and still break each other aren't found.
- Git 2.38 or newer is needed. With an older git no row gets a line, and the log says why once per repository.
  Whenever git fails, the lines of that repository's rows go, since nothing on a row says how old a line is.
- Every turn's end costs one tree per checkout and one merge per pair of checkouts. With the handful of worktrees
  a person runs at once that is a few tens of milliseconds. A repository with one checkout costs nothing.
- The unreferenced objects of folders that did change stay until git's own clean-up takes them.
