# 0085. The window sorts the workspaces, main keeps your order, and rows hold still while you reach for one

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The sidebar kept workspaces in the order they were made, so with many open the one you just worked in could be at the
end. Snuffish asked to sort them by recent activity, to keep those that need you at the top and to pin some. A list
that reorders itself moves rows from under the pointer, and changes which row ⌘1–9 open.

## Decision

- **Activity is a turn that starts or ends.** Main keeps when, across launches. Starting a session or
  reopening one from History counts too, since you just asked for it. Picking a row, a restart and a launch don't: they
  would put on top what you only looked at.
- **Sorting is the window's.** Main keeps the order you made, so Your order brings it back. The choice is kept in the
  page's `localStorage`, as a panel's size is ([0065](0065-panels-you-can-resize.md)): it is picked at the list, not in
  Settings.
- **⌘1–9 go by the order shown,** so a chip never lies.
- **Rows hold still while you reach for one:** while the pointer moves over the list and for three seconds after, while
  the keyboard walks it, while hints label it, and while a session is dragged. A pointer that only rests there doesn't hold the order for good.
- **Pinned, then what needs you, then the rest,** in either sort. A pin is for a place and a number that hold, so
  nothing goes above it; a pinned workspace that needs you says so where it stands.

## Consequences

- A number can open another workspace than it did a minute ago when the list sorts by activity. Pin one to keep its
  number.
- A plan's next phase runs in a new session, so in a new workspace. It shares the pin of the phase before,
  whose own row is gone, and unpinning it takes off both.
