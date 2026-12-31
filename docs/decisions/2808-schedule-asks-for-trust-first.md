# 2808. Schedule asks for trust first

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2434. A scheduled run asks before it sends, and only you can schedule one](2434-a-scheduled-run-asks-before-it-sends.md);
  extends [2420](2420-a-session-keeps-its-trust.md) to a schedule's runs

## Context

A run in a folder whose settings you hadn't trusted stood at the trust card, and Claude heard nothing until you came
back. Without *Remember* every later run did the same ([#2519](https://github.com/snuffish-labs/moonvane/issues/2519)).
Nobody is there when a run starts; you are when you schedule it. Snuffish picked the first of three drawn directions,
asking as you press Schedule, on 2026-12-31.

## Decision

- **Schedule asks, and nothing is kept until you answer.** Main reads the folder as the trust card does, and asks
  nothing where the card wouldn't either.
- **A yes is for this schedule, and holds to the fingerprint** of [0011](0011-remembered-trust.md). It isn't
  *Remember*: other sessions in the folder still ask. A run in a new worktree goes by it while the folder's settings are
  the ones you said yes to and the worktree loads nothing more. It may load less: a file that isn't committed isn't there.
- **User settings only is kept too,** so its runs don't ask. 2420 doesn't save a no, since you are there to be asked
  again. Here nobody is.
- **Settings that changed since ask again,** in the run. Loading what nobody saw would let one run write the hooks of
  the next.
- **Forget ends a yes,** as it does for a session's and a plan's.

## Consequences

- A run can still stand at its card: after a change to the settings, and for a schedule from before this. Scheduling it
  again answers for all of its runs.
- In a new worktree the settings are the committed ones. With changes to them that you haven't committed, the worktree has another version than
  the one you said yes to, so each run asks until you commit them.
- The question says how many hooks and MCP servers there are, not what each one runs, as drawn.
