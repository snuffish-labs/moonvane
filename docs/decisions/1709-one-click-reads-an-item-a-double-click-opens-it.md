# 1709. One click reads an item beside its list, a double-click opens it

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

DevOps shows the picked item in a panel beside its list, but a click on a row opened the item's page at once. The panel
could only be read by moving there with the keys. *Threads* already picked on a click and opened on ↵.

## Decision

**While the picked item shows beside the list, one click only shows it there. A double-click, ↵ and Open open its page.**

- Where nothing shows beside the list, one click opens the page, since there is nothing else it could show.
- A row without an item still unfolds on one click, and a button in a row still acts on one.
- ↵ and the hint keys click without a pointer, which is how a row tells them from one click.

We didn't choose to wait after one click to see whether a second comes: the panel would answer late every time.

## Consequences

- Opening a page with the pointer takes one click more, in a window with room for the panel.
- What one click does depends on the window's width.
- A test that clicks a row has to say that it is a pointer's click (`detail: 1`), or it counts as ↵.
