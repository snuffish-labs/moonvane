# 0055. Back to CLI archives the session here

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

Back to CLI takes a running session to a terminal, with `claude --resume`. Two programs that resume one conversation
both write to it, and neither sees what the other wrote. MoonVane can't tell when a terminal is done with it.

Since Visual Companion went, the row only stopped Claude's turn: nothing was copied and nothing was said.

## Decision

Back to CLI (⇧⌘E) copies the command that resumes the conversation, then archives the session, as ⌘⌫ does.

- **The command is pasted by hand.** MoonVane doesn't open a terminal: which one, and in which window, is the user's.
- **It asks nothing first.** Archive doesn't either, and Reopen in History brings the session back.
- **The session stays when something would be lost.** Before its first message a session has no conversation, a message
  queued behind a turn is only known here, and the clipboard can refuse. The status bar says which, and nothing else
  happens.

## Consequences

- A turn that runs ends, as with Archive. The terminal goes on from what was saved.
- Reopening the session from History while the terminal still has it brings the two writers back. Nothing warns of it.
- History's Back to CLI copies the same command. It archives nothing, since a past session has no process here.
