# 2393. The terminal is xterm.js under the conversation, and most keys are its program's

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A session has shells of its own, in a process apart
([2410](2410-terminals-run-in-a-process-of-their-own.md)). The window has to draw what they write, and share the keyboard
with them: a program in a terminal takes keys that are MoonVane's elsewhere, such as Esc, Space and Ctrl K.

Snuffish picked *Under the conversation* of three directions on 2026-12-29
([#2373](https://github.com/snuffish-labs/moonvane/issues/2373)). Its drawing had ⌃` as the key.

## Decision

- **xterm.js draws it** (`@xterm/xterm` 6.0.0 with its add-ons for the size and for web addresses), as in VS Code. It is one file of 330 kB, read with
  the first terminal you open, so it has a folder and a budget of its own in `perf-budgets.json` and the first paint
  doesn't pay for it.
- **In a terminal, a key is the program's** unless it has ⌘ on a Mac, or Ctrl⇧ elsewhere. Those are the keys terminal
  apps keep for themselves. The key that folds the terminal works from inside whatever you change it to.
- **⇧⌘T opens it, not ⌃\`.** On a Swedish keyboard, and others where \` waits for a letter to put it on, ⌃\` can't be
  pressed as one key. The key can be changed in Settings.
- **One key for three things:** it opens the terminal, goes to it from elsewhere, and folds it from inside. A key that
  folded a terminal you only wanted to get back to would cost a second press each time.
- **What you give Claude lands in your message,** as a block of code. You read it before it goes, since a terminal can
  show a secret.
- **A link needs ⌘ with the click,** because a plain click starts a selection. Pointing at one shows the address it opens,
  which its words can differ from.

What we didn't pick:

- **Our own drawing of a terminal.** Full-screen programs, wide letters and selection are years of work in xterm.js.
- **Its WebGL drawing.** Faster for floods of text, but larger, and one more thing that can fail on a graphics card.

## Consequences

- On Linux, Ctrl K and the other keys with Ctrl alone don't reach MoonVane from a terminal. Fold it, or click outside it.
- A program that asks the terminal something while it is folded gets no answer, since nothing draws it then. An answer
  that came once you open it again could land in your shell as if you had typed it.
- Programs that take the mouse in its oldest form don't hear it.
- Paste is ⌘V or the Edit menu's. The right-click menu has none, since MoonVane's page may write to the clipboard but not
  read it.
