# 0065. Panels are resized with one divider, and keep one size per kind

- **Status:** Accepted; amended by [2791](2791-every-pane-in-a-view-is-resizable.md)
- **Date:** 2026-12-23

## Context

The sidebar and most panels beside a view had a fixed width. The workspace's panes and a session's stage could be
resized, each with a divider of its own, and only the panes kept their sizes. Making the rest resizable needs one
answer to how a divider works, what it may not squeeze and where sizes are kept.

## Decision

- **One divider for all of them,** the workspace panes' (`src/ui/components/Divider.tsx`): drag it, move it with the
  arrow keys while it has focus, or double-click it to get the usual size back. At rest only the hairline that was there
  shows.
- **One size per kind of panel,** not per session or per pull request: a width is about your screen and your eyes, not
  about what is in the panel.
- **Kept in the page's `localStorage`,** on each computer. It isn't a setting: nobody looks for it in Settings, and two
  computers rarely have the same screen.
- **What a panel stands beside keeps a least width.** In a narrow window that lowers the panel's largest size. The size
  you chose comes back when there is room.
- **No divider where panels stack** or fold to a rail.
- **Hand-built, not ui-sdk.** [Decision 0004](0004-ui-sdk-for-hard-widgets.md) names a resizable among its widgets, but the panes' divider was
  already our own and does everything asked here in one small component.
- **Fixed as before:** menus, popovers, dialogs, the menu-bar panel, the Settings sections, the side columns of the
  handoff sheet, subagents and feedback, and the sprint board's columns.

## Consequences

- Clearing the page's storage puts every panel back at its usual size.
- Two reviews side by side have the same width for their file lists; changing one changes the other.
