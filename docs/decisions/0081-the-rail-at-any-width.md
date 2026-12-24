# 0081. The sidebar's rail is a choice at any window width

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The sidebar folded to a 52px rail only in a window under 960px. Snuffish asked for the rail at any width, to free up
space on a smaller monitor, and for MoonVane to remember it. [Decision 0065](0065-panels-you-can-resize.md) says that
nothing that folds to a rail has a divider, and ⌘B hides the file tree in a pull request's review.

## Decision

- **The sidebar's edge goes on to the rail.** Dragged more than halfway from 200px to the rail, it snaps there, and
  the rail's edge dragged out as far brings the sidebar back. The arrow keys go the same way in one press. This is the
  one panel whose rail has a divider; the others keep 0065's rule.
- **⇧⌘B, not ⌘B.** ⌘B folds the panel inside a review and stays there, so with Shift it folds the window's own.
  One key for both would do two things depending on the view, and in a review you may want either. Space b, the
  button at the sidebar's foot, `:sidebar` and ⌘K do the same.
- **Under 960px the window decides.** It has the rail whatever you chose, with no edge to drag and no button. The keys
  say why in the status bar. In a wider window your choice is back.
- **Kept beside the width.** The choice is `moonvane.sidebar.rail` in the page's `localStorage`, as 0065 keeps sizes. A
  drag is kept when you let go, so one that ends on the rail leaves the last full width as it was.
- **It doesn't move.** The sidebar changes width at once, for everyone, so there is no motion to reduce.
- **The chat holds its place.** What you read stays at the top while its lines wrap anew
  (`src/renderer/chat/log-place.ts`). The browser's scroll anchoring doesn't do it, since the chat's log is a size
  container.

## Consequences

- Styles for the rail hang on the window's `data-rail`, not on a media query. Below 960px still decides what else
  changes in a narrow window, such as that a workspace shows one pane.
- The setup checks stay hidden on the rail, as they were, now also in a wide window.
