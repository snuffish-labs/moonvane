# 2251. A coordinator's sessions stay in its workspace

- **Status:** Accepted; other sessions beside them amended by [2456](2456-a-coordinators-workspace-is-for-its-own-sessions.md)
- **Amended by:** [2456. A coordinator's workspace is for its own sessions](2456-a-coordinators-workspace-is-for-its-own-sessions.md)
- **Date:** 2026-12-28

## Context

A session a coordinator started could be moved to a row of its own or to another workspace, and stayed there after a
relaunch ([#1388](https://github.com/snuffish-labs/moonvane/pull/1388)). The coordinator's row still counted it, so it
said `1 session` with none under it. On 2026-12-28 Snuffish did this with a drag and reported it as a bug.

## Decision

- **A session a coordinator started is always in its coordinator's workspace.** It can be split beside the others
  there, but not leave: no drag, key or button takes it to another workspace or a row of its own.
- **A coordinator that moves takes them with it.**
- **Main keeps it so,** after each change and at launch, so one that was dragged out before comes back by itself.
- **Archiving the coordinator frees them,** since they then go on as ordinary sessions.

## Consequences

- To see a coordinator's session beside one from another workspace, place that one in the coordinator's workspace.
