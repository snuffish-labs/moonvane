# 0025. The sidebar's rows are workspaces: a split tree of panes with tabs, owned by main and kept by place

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

The sidebar listed one row per session, and the window showed one session at a time. The design base planned a
two-pane split (⌘\), which was never built. On 2026-12-17 Snuffish drew single sessions, a split of three and a
group that slides out, and asked for a layout you can shape freely by dragging sessions into panes, and for it to
last across launches. The WORKSPACE canvas ([artboard *Workspace · A*](https://claude.ai/artifact/KxiXB4WQz1Cdm9H5TFCgGX))
draws it, with keys to do the same without a mouse.

## Decision

- **A row is a workspace**: a tree of splits (side by side or one above the other, each with a share between 15% and
  85%) whose leaves are panes, each pane a stack of session tabs. One session alone is a plain row; one pane with
  several tabs is a group; several panes is a split. This replaces the two-pane split.
- **Every session is in exactly one workspace.** A new session gets a row of its own at the end. A session that
  leaves takes its pane with it when it was the pane's last tab, and its split gives way to the other side.
- **Main owns the workspaces** (`src/workspaces.ts`, pure functions). The window asks to move a session, show a tab
  or set a divider; main applies it and sends the list back. The renderer keeps only what is passing: a drag, a
  hover, the slide-out.
- **Kept by place, not id.** Session ids start again at 1 each launch, so `open-sessions.json` holds
  `{ sessions, workspaces }` and a workspace names its sessions by their place in that list, written in the same
  rename. A file from before is the list alone, and each session comes back in a row of its own.
- **The window's selection stays a session**: the focused pane's. From WS3 the stage shows the workspace that holds
  it, so Needs you, ⌘J, the palette and History go on picking sessions as they do.
- A workspace has no name of its own yet: its row says its focused session's.

## Consequences

- The list caption becomes `WORKSPACES`, and ⌘1–9 pick rows.
- From WS3, several sessions' views show at once. Only the focused pane's view takes its keys and raises its
  alerts; the others are drawn but quiet, as a hidden view was.
- A plan's next phase starts in a row of its own, as any new session does; the plan row (`planRows`) still hides
  the earlier phases' rows. Putting the next phase in its predecessor's pane is left for later.
- An older Klådler can't read the new file, so going back a version loses the open sessions once. A saved layout
  that can't be read is left out with an error, and its sessions come back in rows of their own.
