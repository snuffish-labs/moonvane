# 2500. The workspaces fold for the title bar's place, and are never left out without a sign

- **Status:** Accepted; amends [2218](2218-one-place-for-the-whole-window.md)
- **Date:** 2026-12-30

## Context

The title bar's switch (⇧F, [2218](2218-one-place-for-the-whole-window.md)) narrows every list but the sidebar's
workspaces. In the direction Snuffish picked for that list ([2470](2470-workspaces-under-their-repository.md)), the
switch folds the other projects and hides none. The switch isn't in the title bar while a session shows, so a list that
followed it by leaving sessions out would do so with nothing to say it. The same list got a filter and a line for what
is idle ([#2462](https://github.com/snuffish-labs/moonvane/issues/2462)), which leave out more.

## Decision

- **The projects elsewhere fold to their headings** while the switch has one place, and that place's own are open. The
  headings say how many are there and whether they work. A list that isn't grouped has no headings, and stays as it is.
- **Those folds are the place's, not yours.** One you turn meanwhile holds until another place is picked, and
  *Everywhere* brings your own back.
- **A review whose Azure DevOps project isn't known** may be in the picked place, so its heading stays open.
- **What waits for you, and the session you have open, are always listed,** whatever Show has picked. The chip *Only
  working ×* says that some are left out, and the filter is kept for the next start with it.
- **Idle for a day folds away by default,** and only what holds nothing: no unsent change, no failure, no pin. The line
  counts them and starts folded. A session that starts again with MoonVane counts as idle, or every launch would list
  them all for a moment.
- **⌘1–9 go by what is listed,** so a filter or a fold moves the numbers. The command menu finds the rest.

## Consequences

- A session you left yesterday is one click further away, until it is pinned or the folding is turned off in the menu.
- Moving a project moves the workspaces of it that are left out or idle too, so none of them pulls it back later.
