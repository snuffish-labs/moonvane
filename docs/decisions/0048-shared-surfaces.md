# 0048. Subagents share a surface through sections they own

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

Each subagent opened surfaces of its own, so a job split over five of them gave five tabs. Any subagent could also patch
any open surface, and overwrite what another had written. Issue
[#713](https://github.com/snuffish-labs/moonvane/issues/713) asks for one surface with a section per worker.

## Decision

- **A section is a `card` or `part` with `owner`.** No new primitive: these already group and name content.
- **The owner is the `name` from the Agent call**, not the task id as the issue suggested. Claude writes the surface before
  it starts the subagents, and a task id doesn't exist until one has started.
- **The same name is the worker's key in `$data`**, so one word decides both what it may patch and where it reports.
- **The session host enforces it**, from the tool call's own subagent. A patch that reaches outside is refused whole,
  as a patch that breaks the surface already is.
- **Whoever opened the surface can change all of it.** Surfaces without sections work as before.
- **The window works out a section's status** from the subagents it already follows. The surface doesn't store it, so
  nothing has to be patched when a worker ends, and the two can't disagree.
- **A running section's mark stands still**, since several run at once and a region has one spinner.

## Consequences

- A subagent started without a `name` can't own a section, and can't patch a surface that has them.
- Which subagent made a call comes from Claude Code's messages. A call that MoonVane can't tie to a subagent counts as
  the main thread's, as it does for the questions subagents ask. Sections stop mistakes between workers; they aren't a security boundary.
- History shows who owned a section, not how the subagent ended.
