# 2242. A push after the approval is yours to see first

- **Status:** Accepted; what counts as seen amended by [2352](2352-reading-a-late-push-anywhere-counts.md)
- **Date:** 2026-12-28
- **Amended by:** [2352. A push after the approval counts as seen wherever you read it](2352-reading-a-late-push-anywhere-counts.md)

## Context

An approved pull request of yours stood under *Ready to merge* also when a teammate had pushed to it since, and nothing
said so ([#1859](https://github.com/snuffish-labs/moonvane/issues/1859)). Unless the branch has a rule that resets them, both
hosts let the votes stand. Snuffish picked from three drawn directions that it goes to *Needs you* until you have seen the
push.

## Decision

**What someone else pushed after the newest approval stands before the merge, once.** *See the push* is the main button
and shows only those pushes. When Files has shown them, the pull request is ready to merge again. Merge… stands beside it
all the time, since the votes still count.

- **Only what the host tells is said.** Azure DevOps names who pushed. GitHub does that only for a force push, so
  elsewhere the row says *New commit by Jonas*, who wrote it.
- **What isn't known is no push, and no pass either.** Where the time of a vote or a push can't be told, the row stays
  under *Ready to merge* and says *Approved, pushes since not known*, with why in the panel. It isn't held back: nobody has
  checked the names in Azure DevOps' vote notes against a real answer, and if they are wrong, nothing would be ready.
- **Your own pushes never count,** and neither does what your own force push wrote anew.
- **The window keeps what you have seen,** the last commit by someone else for each pull request, in the page's own
  storage with your drafts. No host knows it, and nothing outside the window needs it.

What was turned down:

- **Counting it as seen when any page of it opens.** Your page can open on every change, where nothing says which are
  new.
- **A file in the profile.** It needs a channel and a reader in both hosts' code for one commit that only the list reads.

## Consequences

- Each sync asks Azure DevOps for the pushes of each approved pull request of yours, and for the commits of the late
  ones. GitHub gets one more question, only when an approved one has moved.
- Commits that Claude makes under another account than yours count as someone else's.
- On another computer, or once the page's storage is cleared, you are asked to look once more.
