# 0067. Closing the window quits, and asks when a session is busy

- **Status:** Superseded by [0070](0070-closing-leaves-the-menu-bar.md)
- **Date:** 2026-12-23

## Context

On macOS the red close button only hid MoonVane's window, as many Mac apps do, so that sessions kept running. Nothing
said so, and the button looked broken. Quitting stops every session, so quitting without a word could end work that is
still running.

## Decision

- **Closing the main window on macOS quits**, the same way ⌘Q does.
- **It asks first when a session is busy:** one is in a turn, runs a shell, subagent or workflow in the
  background, or its card waits for an answer. Cancel leaves the window and the sessions as they are.
- **⌘Q doesn't ask**, as before. Closing the window on other systems quits without asking, as before.

## Consequences

- To keep sessions running out of sight on macOS, hide MoonVane with ⌘H or minimise it.
- ⌘W closes the window too, so on the main window it quits.
- Quitting loses what ⌘Q loses, such as a comment you wrote and haven't sent; the question doesn't look at those.
