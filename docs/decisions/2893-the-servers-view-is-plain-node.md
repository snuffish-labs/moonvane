# 2893. The server's view is plain Node, and answers approvals

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

`moonvane --remote-control` with no word opens a full-screen view in the terminal, as Snuffish picked it (boards `SV-*`,
[2869](2869-sessions-on-your-own-server.md)). The plan suggested Ink for it, which draws a terminal with React. The plan
also left approvals out of the view until a session's own commands could be kept from them.

## Decision

- **No library.** The view is rows of text with one bar at each end. Node reads the keys (`readline`) and knows the colours
  a terminal has. What is left is how wide a letter is and where a line breaks, about 120 lines (`src/server/view/text.ts`).
- **What a key does and what shows are plain functions** of what is known and what is chosen, so tests need no terminal for
  them.
- **It paints its own ground in Mocha,** also in a light terminal, so the colours read as they were chosen. With 16 colours
  or fewer it takes the terminal's own.
- **Approvals can be answered in it.** They go over the command's socket, which a session's commands can't open
  ([2883](2883-a-servers-command-has-a-socket-of-its-own.md)). An answer names the card it is for, a key pressed as a
  card comes up isn't one, and an approval that doesn't fit says how many lines more it has.
- **Words that ask for a password take the terminal.** The view steps aside for them, so it never sees what you type there.

Not chosen:

- **Ink.** About 25 MB on the server and a second way to draw React, for no layout that rows of text don't do.
- **`v` that opens a pager.** Not every server has `less`, and what a session wrote would reach the terminal as it is.

## Consequences

- What Claude writes is stripped of what a terminal obeys, in one place (`plain`).
- A layout with more than two columns, or a mouse, would be work here that a library has done.
