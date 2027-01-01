# 2933. Trust holds over the first template MoonVane saves in a folder

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** [0011. "Remember for this folder" holds to a fingerprint of what the folder can run](0011-remembered-trust.md),
  [2795. The window lists a project's kit only where trust is remembered](2795-the-window-lists-a-kit-only-where-trust-is-remembered.md)

## Context

A remembered trust holds to which project files exist and what the ones that run or allow something say (0011).
`.moonvane/surfaces` is one of those files. So the first template you saved to a project changed the folder's
fingerprint, and MoonVane stopped reading the project's templates, the one you had just saved too (2795). The sheet
didn't know the name was taken, the stage's tab and the Library showed nothing of the project, and the next session
asked for trust again ([#2919](https://github.com/snuffish-labs/moonvane/issues/2919)). Asking is right when something
else made that folder. Here MoonVane made it, because you asked it to.

## Decision

*Keep the trust over the save*, which the user picked from three on 2027-01-01.

- **Only a trust that held right before.** The folder's trust was remembered for good, for the folder or for it and its
  worktrees, and its fingerprint matches as MoonVane is about to write.
- **Only MoonVane's own first template.** The folder had no `.moonvane/surfaces`, and afterwards the one template in it is
  the one just written. This holds for Save as template, a draft's Name and save, and a move to the project's shelf.
- **The new fingerprint is worked out before the save, not read after it.** It is the one the folder had in that reading,
  with the kit added (`fingerprintsBeforeKit`). Any other project file that came or changed meanwhile is in neither, so
  it asks.
- **The old fingerprint stays beside the new one.** A worktree of the folder has no kit until the template is committed,
  and would ask otherwise. The old one stands for the same settings without the kit.
- **What you did meanwhile wins.** A folder you forgot, or trusted anew with other settings, while the template was saved
  stays that way.

What we didn't pick:

- **Saying that the folder asks again,** in the sheet and the *Saved as* line. What you saved would still seem gone.
- **Leaving the kit out of the fingerprint.** A kit that someone else adds would no longer ask.

## Consequences

- In a folder whose trust was remembered without a kit, a kit that appears any other way still asks: from a pull, by
  hand, or written by Claude.
- Once MoonVane made the kit, the trust covers that there is one. Should you delete it and a pull then bring another, that
  asks nothing, as it already was for a kit that was there when you ticked Remember.
- An empty `.moonvane/surfaces` that was there before, such as after you deleted a project's last template, isn't one the
  save made. The first template in it asks.
- As before, a template added to a kit that is there asks nothing, whoever adds it.
- The fingerprint says that there is a kit, not what is in it. So a worktree of the folder on a branch that brings a kit
  of its own, with the other settings the same, asks nothing either, as in any repository you trusted with a kit.
- A yes without Remember isn't kept over the save. Nor is the trust in a worktree MoonVane made, or in the folder of a
  pull request of yours: it is remembered for the repository, which has no kit yet.
- A folder with no project settings never asked, so it has no trust to keep. Its first template makes the next session
  there ask, and the window reads its shelf once that is remembered.
- A folder in `trustedFolders` can hold two fingerprints, with a space between, as your pull requests' repositories do.
