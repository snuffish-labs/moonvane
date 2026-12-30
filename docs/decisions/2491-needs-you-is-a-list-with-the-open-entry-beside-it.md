# 2491. Needs you is a list with the open entry beside it

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Needs you was one column of cards in the middle of the window, with one card open among the folded ones. A long
comment or change pushed the rest out of sight and its own buttons below the window's edge, while a wide window stood
mostly empty. Snuffish called it messy on 2026-12-29 and picked *A. List with the open one beside it* from
[three directions](https://claude.ai/artifact/V3cGtL3je6CdoYkFvCdNCQ).

## Decision

- **The list stays at the left, and the open entry has the rest.** Each scrolls on its own.
- **An entry's buttons are in one bar at its foot,** so they are in sight however long it is.
- **A wide window has a third part,** which says what the open entry is about. It is for reading: what you answer with
  stays in the entry.
- **Only the look changes.** What waits, its order, the counts, the alerts and the keys are as they were.

## Consequences

- A new kind of entry needs a row, a body and its buttons in the bar, not a card that folds.
- The boards `NY-*` win over the older ones on where things stand in this view.
- The panel that answers from outside the window keeps its cards, since it has no room for a list beside them.
