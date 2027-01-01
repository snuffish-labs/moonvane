# 2915. A draft is marked ready from the list, and asked first

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

MoonVane opens pull requests as drafts, and could not mark one ready for review
([#2657](https://github.com/snuffish-labs/moonvane/issues/2657)). Marking one ready asks people for a review, and
nothing takes that back. Snuffish picked direction 1A, *In Pull requests, asks first*, from
[three](https://claude.ai/artifact/GvZXajpEFyxh5uD1DvjjJ5) on 2027-01-01. Not picked: a button on the strip over the
session's chat, and one press on the pull request's own page.

## Decision

The picked draft has **Mark ready…** where one that is ready to merge has **Merge…**, and a dialog of the same kind
asks first. What the pick left open:

- **M opens both dialogs.** A pull request is never ready to merge and a draft at once, and both move your own one step on.
- **Something in the way doesn't stop it.** You may want a review of work that conflicts. What Claude can do about it stays
  the main button, Mark ready… stands beside it, and the dialog says what is in the way.
- **The dialog says what was never pushed,** when a session on this computer works on the branch. Reviewers don't see those
  changes. Without such a session it says nothing about it, since MoonVane doesn't know.
- **It names who is asked only in Azure DevOps.** GitHub asks reviewers while it is still a draft, and adds the code owners
  once it is ready. It doesn't tell beforehand who they are.
- **The commit isn't compared,** unlike in a merge ([0061](0061-merge-from-the-list.md)). A push in between changes
  nothing that is sent.

## Consequences

- The pull request's own page and the strip have no such button. From there you go to the list.
- The row says *Marked ready* until the next sync has it in its new group.
