# 1792. The workspaces get the sidebar's room, and what you open now and then is in a menu

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

The sidebar had eight fixed entries around its list, each 40px tall, and Tour and Settings had just come. In a window
800px tall the list got 343px and showed 5 of 13 rows whole. Snuffish: "There's pretty many menu options now, it's hard to
see the workspaces."

## Decision

- **History, Tour, Settings and Fold sidebar are in More,** a menu behind three dots at the end of the usage line. Their
  keys work as before. You open them now and then, so a second click costs little.
- **Needs you, Pull requests and DevOps keep their rows,** with name, count and key: you look at them to see whether
  something waits.
- **New session is a + at the heading of `WORKSPACES`,** where the new row will stand.
- **A new entry goes in More** unless you need to see it without opening anything. So the list keeps its room.

The list now gets 551px in the same window, and 8 rows show whole.

Snuffish picked this from three drawn directions
([#1787](https://github.com/snuffish-labs/moonvane/issues/1787)). What we didn't pick:

- **Icon strips.** The same room with everything one click away, but seven entries without a name, and no gain on the rail.
- **Icons in the title bar.** The most room, 679px, but also without names, away from the list, and tight at 960px.

## Consequences

- The arrow keys on More walk the sidebar as on every other entry, so they don't open the menu as on other menu buttons.
  Enter, Space and a click do.
- More is marked while History shows, since History has no row of its own to mark.
