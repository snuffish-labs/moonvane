# 2342. A turn's steps open in a dialog, which reads a long output when it is asked for

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A turn's receipt sums up what it did, and "All n steps, in order" listed one line a step under it. What an edit changed or
a command printed was nowhere, so Snuffish read a turn as "some kind of summary" and asked to see in detail what it did
([#2338](https://github.com/snuffish-labs/moonvane/issues/2338)).

A tool's output reaches the chat with its middle left out: past 20,000 characters while the session runs, and past 2,000
once it is opened again, since all of its messages are then sent at once.

## Decision

- **Every step opens in a large dialog,** the list at the left and the picked step in full at the right. Snuffish picked
  this and a small popup at a row in the receipt, both, from six drawn directions. The receipt and Claude's texts in the
  chat stay as they are.
- **A cut output is read whole when its step is opened,** from the session Claude Code keeps, one call at a time
  (`session:output`). Where it can't be, the step says that its middle is left out, and why.
- **⌘F in the chat lists the steps under the receipt at a match,** as before. A dialog that opened over the find box while
  you type in it would take the focus from it.

## Consequences

- The limits on what the chat is sent stay, so a long session opens as fast as it did.
- Reading one output reads the session's whole file. That is a wait after a click, not on every turn.
- What Claude Code itself cut before it kept an output stays cut.
