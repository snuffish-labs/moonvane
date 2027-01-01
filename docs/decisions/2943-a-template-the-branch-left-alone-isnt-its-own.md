# 2943. A template the branch left alone isn't the branch's own

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** [2941. A worktree's templates are read by its own trust, beside its repository's](2941-a-worktrees-templates-are-read-by-its-own-trust.md)

## Context

In a worktree, the Templates tab has what only the branch has in a group of its own, with the line that the repository's
other sessions get it once the branch is merged. Record 2941 told that by the files: what the repository's folder hasn't
the same is the branch's. A worktree that is behind breaks that. When someone changes or deletes a template in the
repository after the branch began, the worktree still has the old one, and the tab would say that a merge brings it to the
others. It doesn't: git keeps the repository's change.

## Decision

- **Git says what the branch changed.** A template that is as it was at the last commit the branch and the repository's
  folder share, also counting what isn't committed, is one the branch left alone.
- **One left alone, and changed in the repository since, is the repository's.** The tab shows the repository's version in
  the repository's group, and nothing for one that was deleted there.
- **One the repository has with a mistake is no such version,** so the worktree's stays.
- **The files still come first.** Git is asked only about templates that differ, and one not committed counts as the
  branch's own.

What we didn't do:

- **Show both versions.** The session would have two cards of one name, and one of them is only out of date.
- **Word the line more loosely.** It is what tells you to merge, so it has to be true.

## Consequences

- Claude is still told of the worktree's old version, since that is the file in the session's folder. Use here on the
  repository's version puts its source in the message.
- Once a branch is squashed into another commit and the repository changes the template again, the worktree's version
  counts as the branch's own: git finds no newer commit that the two share.
