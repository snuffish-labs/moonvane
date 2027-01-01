# 2941. A worktree's templates are read by its own trust, beside its repository's

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** [2795. The window lists a project's kit only where trust is remembered](2795-the-window-lists-a-kit-only-where-trust-is-remembered.md)
- **Amended by:** [2943. A template the branch left alone isn't the branch's own](2943-a-template-the-branch-left-alone-isnt-its-own.md)

## Context

A session in a worktree MoonVane made saves a template in the worktree, and Claude is told of the worktree's templates as
the session starts. The window listed only the folders you work in, and a worktree of MoonVane's counts as its repository
there. So the session's Templates tab showed neither what it had just saved nor the repository's templates, and the save
sheet didn't know a name was taken ([#2939](https://github.com/snuffish-labs/moonvane/issues/2939)). The user picked from
three on 2027-01-01: both show, with what only the branch has in a group of its own.

## Decision

- **Each folder by its own trust.** The worktree's shelf is read only while its settings, as they are now, are the ones
  remembered for its repository, as at the start of a session there. The repository's is read only while its own are.
  One being trusted never opens the other.
- **The same check on every call.** Reading, deleting or using a template in a worktree goes through it, not only the
  list. The Library's other changes, such as a rename or a move, are refused there: it lists no worktree.
- **The same is told by content.** A template is the repository's too when its folder has a file of that name that says
  the same and has no mistake. Where the repository's folder isn't read, the files' names alone tell.
- **The branch has the say.** One that both have in two versions is the worktree's, and shows once.
- **Compared with the repository's folder, not with a branch.** After a merge on GitHub or Azure DevOps, a template stays
  the branch's own until that folder is pulled.
- **Only MoonVane's worktrees.** One you made yourself is a project of its own, with its own trust, as before.
- **Uses and your choice for Claude go by the repository's path,** since a session in the worktree is started with those.
  A delete in a worktree leaves both, since the repository's folder and its other worktrees can have the file too.

What we didn't do:

- **Ask git what the branch added.** A template you haven't committed would be missing, and that is the one just saved.
- **Put worktrees' shelves in the Library.** It lists projects, and a worktree goes when its session is archived.

## Consequences

- The first template in a worktree of a repository that had none changes the worktree's settings, so the worktree isn't
  read until you trust them for good, as [2933](2933-trust-holds-over-the-first-template-moonvane-saves.md) has it.
- A worktree whose repository's folder is gone has nothing its trust goes by, so nothing there is read.
- Claude is told of the worktree's templates, in the worktree's version. One that only the repository's folder has isn't
  on that list, since a session reads a project's template as a file in its own folder. You can still use it from the
  tab, which puts its source in the message.
- On a detached `HEAD` the shelf has no branch's name.
- A session in a folder inside the worktree that the repository's checkout lacks has nothing to compare with, so its
  worktree's shelf isn't listed.
- A template you turned off for Claude stays off for a later one of the same file name, once a worktree deleted it. The
  Library shows the switch as soon as the repository's folder has the file.
