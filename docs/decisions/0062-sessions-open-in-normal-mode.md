# 0062. A session opens in normal mode, not in its message box

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

[Decision 0016](0016-vim-style-keys.md) put focus in a session's message box whenever you opened the session. You often
open a session to read it, and then the box had the keys: J, Space and the other single keys were typed instead of
acting, until you pressed Esc.

## Decision

- **Opening a session focuses the view, not its message box.** The status bar says NORMAL. This replaces the message
  box in point 2 of decision 0016; a view with an open card or a first row still gets focus there.
- **You go to the box when you want to write:** ⌘L, Space m or a click. A click in another pane's box still shows that
  pane and types there.
- **New session still starts in its box.** You ask for it (⌘N) in order to write. When MoonVane opens on home by itself,
  the box waits like a session's.

## Consequences

- Single keys act as soon as a session is open.
- Writing in a session you just opened takes one more key.
