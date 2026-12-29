# 2405. You allow each app Claude uses, and one key stops it

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Snuffish wants Claude to test any program on the computer, not only the web app being built
([#2396](https://github.com/snuffish-labs/moonvane/issues/2396)). A click there can send, buy or delete, and MoonVane
can't tell which. Approval cards ask for each tool, so an Always on a click would cover every app.

## Decision

- **An app is allowed by its own card.** Allow lasts for the session. Always on opening or on a click covers that app
  alone, in this repository, until you remove it in Settings. The card is answered in the window: a notification or a
  phone can't show what you allow, and the key that stops Claude is on the computer.
- **Some apps can't be allowed:** password managers, System Settings, macOS's own password questions, and MoonVane
  itself, where Claude could answer its own cards.
- **An app that can run commands can be allowed,** and its card says so.
- **⌃⌥⎋ stops Claude from any program.** Snuffish picked it on 2026-12-29. MoonVane holds
  the key from the first use of an app in a turn until the turn is over, also while Claude thinks between two clicks, and
  the key ends the turn. A subagent that goes on after the turn can use no app. When another app holds it, Claude does nothing.
- **Everything goes through one guard in main,** so neither a tool nor the helper can go past it.

What we didn't pick:

- **Esc alone.** It would stop doing its usual job in your other programs meanwhile.
- **Esc twice.** MoonVane would have to listen to every key you press.
- **Allowing the whole screen once.** Claude would see and reach whatever else is open.

## Consequences

- A new password manager isn't on the list until someone adds it. You are still asked before Claude uses it.
- A step that has begun when you press the key can still finish. None after it starts.
