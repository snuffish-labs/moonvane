# NNNN. Back and forward follow what the window shows

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Snuffish wants to go back and forward through the views as in a web browser, mostly with the mouse's side buttons.
Many things move the window: rows, keys, ⌘K, links, notifications, Esc. The window's route also holds what you wrote
and haven't sent. One press of a side button reaches Electron in several ways: as `app-command`, as a mouse event before
the page gets it, as the page's own event, and as Chromium's own step back in the page.

## Decision

- **The history watches what shows,** so every way to a place counts without being told to. It keeps the view and what
  is open in it, and goes there from the route as it is now. An old route put back whole would take back what you wrote.
- **A step is what you would call a page.** Moves in a list, scrolling, searching, filters and folding are none, nor is
  what the app opens by itself. A place that is gone is passed over, never shown empty.
- **Main hears the buttons, in `before-mouse-event`,** and ends the press there. It comes once for each press, also over a
  drawing's frame, whose presses the page never sees.
- **The keys are ⌃⌘← and ⌃⌘→ on a Mac, and Alt+← and Alt+→ elsewhere.** They are fixed, as `keys.json` names no arrows.

Not chosen:

- **`app-command`.** It isn't on macOS, and the keyboard's own Back key sends it twice.
- **⌘[ and ⌘].** On a Swedish keyboard `[` needs ⌥. ⌘← moves the cursor in a text.
- **Chromium's own history, with an address for each place.** Its entries can't be passed over when a session is archived,
  and a drawing's frame would add its own.
- **The history kept over a restart.** The sessions come back, but where you were an hour ago is seldom where you want to go.

## Consequences

- A new view or something new to open in one needs its line in `src/renderer/window/trail.ts`, or it is no step.
- Over the title bar's empty part, where the system moves the window, the buttons do nothing.
- Esc still goes by each place's own way back and counts as a step like any other.
- Over the running app beside a session, the buttons go through that app's own pages: it is a page of its own.
