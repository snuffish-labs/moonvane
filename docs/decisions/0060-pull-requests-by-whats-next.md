# 0060. Pull requests are ordered by what's next

- **Status:** Accepted; where a pull request opens is changed by
  [1710](1710-the-picked-pull-request-stands-beside-the-list.md)
- **Date:** 2026-12-22

## Context

The pull request inbox grouped by your vote and showed the newest first. It didn't say which one to take next or why,
your own came last whatever state they were in, and dependency updates stood among the reviews. Snuffish asked for a
view that answers both questions within ten seconds, saw three directions on
[the canvas](https://claude.ai/artifact/3oL65aw6AgYM32nBZzwXVw), chose *A · By what's next* and approved the
[build plan](https://claude.ai/artifact/5ZH5EaVjeiw3okqkLLjzBd). Tracking issue
[#1143](https://github.com/snuffish-labs/moonvane/issues/1143) holds the steps.

## Decision

- **Groups say what you do.** *Review now*, *Yours, needs you*, *Yours, ready to merge*, *Waiting for others*,
  *Dependency updates*, *Your drafts*. A sentence on top names the first thing to do.
- **Fixed rules set the order, not Claude.** A new push since your review comes first, then those where only your vote
  is missing, then the longest wait, then those that ask only your team. Every row says its reason in words. What Claude
  found is shown beside it and never moves a row, so nothing jumps when a read is done.
- **A gap is said, never guessed.** Azure DevOps may not have checked for conflicts or builds yet. The row then says
  nothing about them, or says what is missing. It never looks like a pass.
- **A pull request opens where it stands.** The list is one list, and the row unfolds. Only a very wide window shows
  the pull request beside it.
- **Rows, groups and headings are shared with the DevOps view.** Whichever is built first makes them.
- **Merging is the only write, and comes last.** It asks in a dialog that says what will happen, and Azure DevOps gets
  the commit you saw.
- **The last list is kept in the profile,** readable only by you and removed at sign-out, so the view isn't empty at
  start. It holds client titles, names and descriptions, which Snuffish accepted.

## Consequences

- Between the first and the last step the list has the new order in a mix of old and new looks.
- The longest wait is counted from when the pull request was opened. Azure DevOps doesn't say when you were asked.
- The approved canvas replaces the board *Pull requests inbox* for this view.
