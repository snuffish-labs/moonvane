# 2340. Every interface change checks for a right-click option

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Right-click menus ([0029](0029-right-click-menus.md)) were built once, as plan steps CM1 to CM4. Nothing in `AGENTS.md`
made later work think of them, so whether a new row or action got one was up to the agent. On 2026-12-29 Snuffish asked
that the agent always checks whether a right-click option is feasible in what it's doing.

## Decision

Rule 14 in `AGENTS.md`: a change that adds or alters something a person can point at checks whether it should have a
right-click menu, or a new entry in the one it has. If so, the same pull request builds it. If not, the pull request
says why.

- The menu is part of the step, so rule 1 (nothing beside the step) doesn't rule it out. It covers only what the step
  touches.
- A menu that follows 0029 and its boards, with actions the app already has, needs no new pick from three directions.
  Anything else does.

What we didn't pick:

- **A menu on everything.** A menu with nothing useful in it is noise, so the rule asks for a check.
- **A follow-up issue for each missing menu.** The menu is small beside the change, and a second pull request costs more
  than it.

## Consequences

- A pull request that changes the interface can grow by a menu and its test.
- Views that lack a menu today get one only when a step touches them.
