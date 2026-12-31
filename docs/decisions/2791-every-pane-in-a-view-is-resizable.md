# 2791. Every pane in a view can be resized, also Settings' sections

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [0065. Panels are resized with one divider, and keep one size per kind](0065-panels-you-can-resize.md)

## Context

Decision 0065 gave the panels of that time a divider. Views built or redrawn since then have a list and what is picked in
it side by side, at widths of their own: Work's item panel, the picked pull request, Needs you and a pipeline run's page.
Settings' sections were left fixed on purpose. On 2026-12-31 Snuffish asked for every pane to be resizable.

## Decision

- **Every pane that stands beside another in a view has the divider.** A new view with panes has it from the start, and a
  row in the sizes of [`DESIGN.md`](../../DESIGN.md#divider).
- **Work's item panel has one width for all its tabs,** as it is the same panel.
- **Settings' sections and the Tour's features share the sidebar's width.** They stand in its place and had its width
  already, so their edge sets it. A width of their own would make the edge jump each time you open Settings.
- **Still fixed:** menus, popovers, dialogs and sheets with their columns, the menu-bar panel, and the sprint board's
  columns, which share the board evenly.

## Consequences

- Where a panel's usual width depends on the window, it does so only until you drag it. Then your width counts in every
  window that has room for it.
- `--item-panel`, `--needs-list` and the other tokens for these widths are gone; the sizes stand beside each divider.
