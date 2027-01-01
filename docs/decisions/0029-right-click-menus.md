# 0029. Right-click menus: the OS's own for text, links and images, a Mocka menu for app things

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

Right-click does nothing in Klådler's windows: none of them handles Electron's `context-menu` event, and Electron
shows no menu by itself, so even Cut, Copy and Paste are missing from text fields. On 2026-12-17 Snuffish asked for a right-click menu
wherever one is needed, and the [right-click canvas](https://claude.ai/artifact/6hbczEiiGtReqkojTuvgra) drew four
looks (pages *Four looks* and *B variants*, boards B1 to B5). Two things pulled apart: some menus need no more than
the OS gives, and some need to say which session or file they act on, which no native menu can.

## Decision

- **Native Electron menus** for text fields, links and images: Cut, Copy, Paste and Select all, spelling
  suggestions, Open link and Copy link, Copy image. They are the OS's own, so they match the system, the system
  language and its spelling dictionary.
- **A Klådler-styled Mocka menu** for app things: session rows, review files and diff lines, code blocks and lists.
  It is drawn by the renderer from `--surface-raised`, so it follows the theme and the accent.
- **The Mocka menu has three tops**, so no menu carries a header it doesn't need:
  - A full header (status ring, name and folder) when the menu acts on something other than what is shown, such as
    a session row in the sidebar (board B1).
  - One caps title line such as `SRC/MAIN.TS · LINE 1134` when the place matters, such as a diff line or a code
    block (board B3).
  - Nothing when what you clicked is obvious, such as a file row in the review or a card (board B2).
- **Keys in menu rows are plain mono text, not `<Kbd>` chips.** Rule 8 in AGENTS.md is about buttons. A column of
  chips down a menu is noisy, and native menus show their keys as text too.
- **Right-click outlines the row and leaves the shown session as it is.** The menu says which row it acts on; a
  right-click is not a pick.
- **Menus offer only actions the app already has.** A menu is another way to reach a key or a button, not a place
  for new behaviour. The one exception is New session in this folder (⌥⌘N): the design base already names it under
  *Ways to start a session* and plan step *More ways in*, and CM2 builds it with the session row menu.
- **The keyboard opens it too:** ⇧F10 and the Menu key open the menu for the focused row.

## Options considered

- **A, a Mocka menu with key chips.** It looks like the rest of the app, but a chip on every row is busy, and the
  rows read worse than the same keys as text.
- **C, a mini palette at the cursor.** It would reuse the palette's look and search. It is unlike right-click
  anywhere else, and it is the most to build.
- **D, native menus everywhere.** It is the least to build. It ignores Mocka and the accent, and it has no header to
  say which session a menu acts on, which is the point of B1.

## Consequences

- One menu component in the renderer, with three tops; DESIGN.md's *Menu* says how it looks and `--menu` is a new
  token.
- Plan steps CM1 to CM4 build it, in order ([plan](../design/plan-done.md#cm--right-click-menus)).
