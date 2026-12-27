# 2101. You say where a branch lands, and the forecast goes by it

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

A session's row says when its work would conflict with the branch it lands on, which was always the repository's default
branch ([decision 0068](0068-forecast-merges-between-sessions.md)). A session on `release/2.4`, or on a fix that goes
into it, got "Would conflict with main" though nothing of it is merged there. Before a branch has a pull request nothing
in git says where it is going.

Snuffish picked *You say where it lands* on 2026-12-27 from three directions
([#1320](https://github.com/snuffish-labs/moonvane/issues/1320)). The others were to go by the branch's name, and to say
that the line is a guess.

## Decision

- **Lands on, in the row's right-click menu.** It lists the default branch, the branches that are likely, *Another
  branch…* and *It isn't merged anywhere*. The default branch holds until you pick.
- **The choice belongs to the branch in its repository,** not to the session: another session on the branch has it too,
  and a session that switches branch goes by the other branch's. It is kept in the profile's `lands-on.json`. Once the
  branch is gone from the repository, so is its choice.
- **The forecast compares with that branch as last fetched:** origin's, else your own of that name. With *It isn't merged
  anywhere* it compares with none. Two sessions are compared with each other as before.
- **A chosen branch that is deleted stays chosen.** The row then has no line about a branch, and the menu still shows the
  choice. Going back to the default branch by itself would bring back the line you said was wrong.
- **Likely is by name, or by an earlier choice.** `develop`, `release/2.4`, `maint-1`, `2.4.x` and the like, and the
  branches you chose for other work in the repository, the one with the newest commit first and five at most. Git can't
  say what a branch started from once both have moved on, and asking it per branch costs a run each.
- **No menu item where there is nothing to choose:** on the default branch itself, on no branch, for a session that only
  reads, for a coordinator, and outside git.
- **Landing and pull requests don't go by it.** Landing has one target for all of a coordinator's sessions and opens
  pull requests into it ([decision 0088](0088-moonvane-pushes-on-your-press.md)). A choice made for one row must not
  send work somewhere else. Review's *Branch vs main* also stays on the default branch, as its name says.

This replaces what 0068 says of a session on a branch that never lands on the default one. The rest of 0068 stands.

## Consequences

- Each forecast reads the branch of every checkout and the repository's list of branches, a few runs of git more.
- A branch you switch in a terminal is compared again at the next look at the folders, as a commit there is.
- For work that lands on a release, the line can open Review at changes that *Branch vs main* counts from `main`.
