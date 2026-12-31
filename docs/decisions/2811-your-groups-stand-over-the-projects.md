# 2811. Groups you make stand over the projects

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

The sidebar's list can stand under projects and branches ([2470](2470-workspaces-under-their-repository.md)), headings
MoonVane works out itself. Snuffish wanted headings of their own that work the same way, and picked from
[three drawn directions](https://claude.ai/artifact/Xg5mMRw59FRiVgZPgvqf58): your groups over the projects (A), your
groups in place of the projects (B), or groups that hold whole projects (C). Snuffish picked A on 2026-12-31
([#2800](https://github.com/snuffish-labs/moonvane/issues/2800)).

## Decision

- **A workspace in a group stands there and not under its project.** It is in one group at most and moves whole, so a
  coordinator takes along what it started. A plan's next phase takes its place, as it takes a pin.
- **Pinned workspaces and those that need you stand over the groups,** as they do over projects. What needs you is never
  inside a folded heading.
- **Only you fill a group.** No rule puts a workspace in one, and a new session starts in none. A session dragged out to a
  row of its own stays in the group it was in.
- **A workspace in a group doesn't fold away when it is idle.** A group for later would otherwise empty itself after a
  day.
- **Main keeps the groups,** with their order, in `open-sessions.json` beside the workspaces, since the layout there names
  them. What is folded stays with the window, as a project's is.
- **The order of the groups is yours in either sort.** Moving one doesn't change Recent activity to Your order, and by
  recent activity a workspace dropped on a group goes where that sort has it.
- **Removing a group asks nothing.** Its workspaces stay open, back under their projects.
- **New group… makes it at once,** with the name *New group*, and writes its name in the list. Esc keeps that name.

## Consequences

- An empty group stays until you remove it, also when the last session in it is archived.
- The row of a workspace in a group says its repository and branch, which its heading doesn't.
- The tag `group · 2` on a workspace with several sessions uses the same word for something else.
