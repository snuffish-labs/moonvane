# 2118. The merge button says how it merges on GitHub

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

A GitHub repository can allow three ways to merge: squash, a merge commit and rebase. The merge dialog had only a tick for
squash, and [decision 0061](0061-merge-from-the-list.md) offers no rebase. Some branches have a merge queue, which decides
the way itself and answers long before anything is merged.

Snuffish picked from [three drawn directions](https://claude.ai/artifact/UEiHw5TF8xkkuJLKj3MS9L) for
[#2048](https://github.com/snuffish-labs/moonvane/issues/2048).

## Decision

- **The button says the way,** such as *Squash and merge*, and an arrow beside it opens the others the repository allows.
  Picking one changes the button and sends nothing. One line for each way, and the tick from Azure DevOps, were turned
  down.
- **It starts with the way you used last on GitHub.** GitHub remembers it, so MoonVane keeps nothing.
- **The queue is asked for by name.** Where the window showed a queue, the pull request goes to the queue or nowhere, and
  where it showed none it is merged or refused. A queue turned on in between never changes what the button did.
- **The row follows the queue, not the dialog.** The dialog closes once GitHub has queued it. A pull request that is thrown out
  needs you again, until it is put back or gets a push.
- **The rest of 0061 holds:** asked first, sent once, at the commit you saw, past no rule.

## Consequences

- GitHub doesn't document the reasons it gives. One that MoonVane doesn't know is shown as GitHub writes it.
- Azure DevOps' dialog has the same button since [#2117](https://github.com/snuffish-labs/moonvane/issues/2117), with
  squash and a merge commit. It starts with squash every time, as its tick did.
