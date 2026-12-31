# 2456. A coordinator's workspace is for its own sessions

- **Status:** Accepted; what was started from its sessions amended by [2806](2806-a-session-stands-under-the-one-it-was-started-from.md)
- **Date:** 2026-12-29
- **Amends:** [2251. A coordinator's sessions stay in its workspace](2251-a-coordinators-sessions-stay-with-it.md)

## Context

Any session could be dropped on a pane of a coordinator's workspace. The sidebar lists every session there under the
coordinator, so one it never started looked like its own, though the coordinator neither watched nor counted it. On
2026-12-29 Snuffish did this with a drag and reported it as a bug.

## Decision

- **A coordinator's workspace holds the coordinator and the sessions it started, and no other.** No drag or key puts
  another one there.
- **A coordinator goes in no other session's workspace,** since that would mix them the same way.
- **The title bar or a notice says why:** "Only sessions a coordinator started go beside it".
- **Main keeps it so,** after each change and at launch. Sessions that were put together before are parted into two rows, the
  coordinator's and the others', and both keep their layout and stay pinned.

We didn't let another session stand on the panes and only leave it out of the list. A row shows what its panes hold,
and a session on a pane with no row would be hard to find again.

## Consequences

- A coordinator's session can't be seen beside one from another workspace any more.
- A session that a plan's next phase starts isn't started by the coordinator, so it has a row of its own, as before,
  and can't be put back beside the coordinator.
